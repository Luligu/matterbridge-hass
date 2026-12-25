/**
 * @file src/homeAssistant.ts
 * @description This file contains the class HomeAssistant.
 * @author Luca Liguori
 * @created 2024-09-14
 * @version 1.2.0
 * @license Apache-2.0
 *
 * Copyright 2024, 2025, 2026 Luca Liguori.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';

import { AnsiLogger, CYAN, db, debugStringify, er, LogLevel, rs, TimestampFormat } from 'matterbridge/logger';
import { deepEqual, getErrorMessage, hasParameter, wait } from 'matterbridge/utils';
import { WebSocket, type ErrorEvent } from 'ws';

import type {
  HassArea,
  HassCompressedContext,
  HassCompressedState,
  HassCompressedStateDiff,
  HassCompressedStatesEvent,
  HassConfig,
  HassContext,
  HassDevice,
  HassEntity,
  HassLabel,
  HassServices,
  HassState,
  HassWebSocketResponse,
  HassWebSocketResponseCallService,
  HassWebSocketResponseFetch,
  HassWebSocketResponseResult,
  HomeAssistantPrimitive,
} from './haTypes.js';

interface HomeAssistantEventEmitter {
  connected: [ha_version: string];
  disconnected: [error: string];
  socket_closed: [code: number, reason: Buffer];
  socket_opened: [];
  config: [config: HassConfig];
  services: [services: HassServices];
  states: [states: HassState[]];
  error: [error: string];
  devices: [devices: HassDevice[]];
  entities: [entities: HassEntity[]];
  areas: [areas: HassArea[]];
  labels: [labels: HassLabel[]];
  subscribed: [];
  event: [deviceId: string | null, entityId: string, old_state: HassState, new_state: HassState];
  call_service: [];
  ping: [data: Buffer];
  pong: [data: Buffer];
}

/**
 * WebSocket API client for Home Assistant.
 *
 * Manages the WebSocket connection, authentication, keep-alive pings, automatic reconnection,
 * initial data fetching, event subscriptions, and service calls.
 */
export class HomeAssistant extends EventEmitter {
  /** Whether the WebSocket connection is currently authenticated and open */
  connected = false;
  /** Active WebSocket connection to Home Assistant, or null when closed */
  ws: WebSocket | null = null;
  /** WebSocket base URL for Home Assistant (ws:// or wss://) */
  wsUrl: string;
  /** Long-lived access token used to authenticate with Home Assistant */
  wsAccessToken: string;
  /** Logger instance for the Home Assistant client */
  log: AnsiLogger;
  /** Map of Home Assistant devices keyed by their device.id */
  hassDevices = new Map<string, HassDevice>();
  /** Map of Home Assistant entities keyed by their entity.entity_id */
  hassEntities = new Map<string, HassEntity>();
  /** Map of Home Assistant states keyed by their entity.entity_id */
  hassStates = new Map<string, HassState>();
  /** Map of Home Assistant areas keyed by their area.area_id */
  hassAreas = new Map<string, HassArea>();
  /** Map of Home Assistant labels keyed by their label.label_id */
  hassLabels = new Map<string, HassLabel>();
  /** Home Assistant services grouped by domain, or null until fetched */
  hassServices: HassServices | null = null;
  /** Home Assistant core configuration, or null until fetched */
  hassConfig: HassConfig | null = null;
  /** Latest Home Assistant core configuration shared statically across instances, or null until fetched */
  static hassConfig: HassConfig | null = null;
  /** True when the last fetchData() completed all its requests */
  dataFetched = false;
  /** Id of the active subscribe_entities subscription, or null when not subscribed */
  entitiesSubscriptionId: number | null = null;
  private readonly debug = hasParameter('debug') || hasParameter('verbose');
  private readonly verbose = hasParameter('verbose');
  private pingInterval: NodeJS.Timeout | undefined = undefined;
  private pingTimeout: NodeJS.Timeout | undefined = undefined;
  private reconnectTimeout: NodeJS.Timeout | undefined = undefined;
  private readonly pingIntervalTime: number = 30000;
  private readonly pingTimeoutTime: number = 35000;
  private readonly reconnectTimeoutTime: number = 60000; // Reconnect timeout in milliseconds, 0 means no timeout.
  private readonly reconnectRetries: number = 10; // Number of retries for reconnection. It will retry until the connection is established or the maximum number of retries is reached.
  #responseTimeout: number = 10000; // Default WebSocket timeout for responses in milliseconds
  private readonly fetchRetries: number = 3; // Number of attempts for each request of fetchData(). The timeout grows with each attempt.
  private readonly certificatePath: string | undefined = undefined; // Full path to the CA certificate for secure connections
  private readonly rejectUnauthorized: boolean | undefined = undefined; // Whether the WebSocket has to reject unauthorized certificates
  private reconnectRetry = 1; // Reconnect retry count. It is incremented each time a reconnect is attempted till the maximum number of retries is reached.
  private requestId = 1; // Next id for WebSocket requests. It has to be incremented for each request.

  private fetchTimeout: NodeJS.Timeout | undefined = undefined;
  private fetchQueue = new Set<string>();

  /**
   * Emits an event of the specified type with the provided arguments.
   *
   * @template K - The type of the event to emit.
   * @param {K} eventName - The name of the event to emit.
   * @param {...HomeAssistantEventEmitter[K]} args - The arguments to pass to the event listeners.
   * @returns {boolean} - Returns true if the event had listeners, false otherwise.
   */
  override emit<K extends keyof HomeAssistantEventEmitter>(eventName: K, ...args: HomeAssistantEventEmitter[K]): boolean {
    return super.emit(eventName, ...args);
  }

  /**
   * Registers a listener for the specified event type.
   *
   * @template K - The type of the event to listen for.
   * @param {K} eventName - The name of the event to listen for.
   * @param {(...args: HomeAssistantEventEmitter[K]) => void} listener - The callback function to invoke when the event is emitted.
   * @returns {this} - Returns the instance of the HomeAssistant class for chaining.
   */
  override on<K extends keyof HomeAssistantEventEmitter>(eventName: K, listener: (...args: HomeAssistantEventEmitter[K]) => void): this {
    return super.on(eventName, listener);
  }

  /**
   * Gets the default WebSocket response timeout in milliseconds.
   *
   * @returns {number} - The default response timeout in milliseconds.
   */
  get responseTimeout(): number {
    return this.#responseTimeout;
  }

  /**
   * Sets the default WebSocket response timeout in milliseconds.
   *
   * @param {number} value - The response timeout in milliseconds.
   */
  set responseTimeout(value: number) {
    this.#responseTimeout = value;
  }

  /**
   * Creates an instance of the HomeAssistant class.
   *
   * @param {string} url - The WebSocket URL for connecting to Home Assistant (i.e. ws://localhost:8123 or wss://localhost:8123).
   * @param {string} accessToken - The access token for authenticating with Home Assistant.
   * @param {number} [reconnectTimeoutTime] - The timeout duration for reconnect attempts in seconds. Defaults to 60 seconds.
   * @param {number} [reconnectRetries] - The number of reconnection attempts to make before giving up. Defaults to 10 attempts.
   * @param {string | undefined} [certificatePath] - The path to the CA certificate for secure WebSocket connections. Defaults to undefined.
   * @param {boolean | undefined} [rejectUnauthorized] - Whether to reject unauthorized certificates. Defaults to undefined.
   */
  constructor(url: string, accessToken: string, reconnectTimeoutTime: number = 60, reconnectRetries: number = 10, certificatePath?: string, rejectUnauthorized?: boolean) {
    super();
    this.wsUrl = url;
    this.wsAccessToken = accessToken;
    this.reconnectTimeoutTime = reconnectTimeoutTime * 1000;
    this.reconnectRetries = reconnectRetries;
    this.certificatePath = certificatePath;
    this.rejectUnauthorized = rejectUnauthorized;
    this.log = new AnsiLogger({
      logName: 'HomeAssistant',
      logTimestampFormat: TimestampFormat.TIME_MILLIS,
      logLevel: this.debug ? LogLevel.DEBUG : LogLevel.INFO,
    });
  }

  private onOpen = (): void => {
    this.log.debug('WebSocket connection established');
    this.emit('socket_opened');
  };

  private onPing(data: Buffer): void {
    this.log.debug('WebSocket ping received');
    if (this.pingTimeout) {
      clearTimeout(this.pingTimeout);
      this.pingTimeout = undefined;
      this.log.debug('Stopped ping timeout');
    }
    this.emit('ping', data);
  }

  private onPong(data: Buffer): void {
    this.log.debug('WebSocket pong received');
    if (this.pingTimeout) {
      clearTimeout(this.pingTimeout);
      this.pingTimeout = undefined;
      this.log.debug('Stopped ping timeout');
    }
    this.emit('pong', data);
  }

  private onError(error: Error): void {
    const errorMessage = `WebSocket error: ${getErrorMessage(error)}`;
    this.log.debug(errorMessage);
    this.emit('error', errorMessage);
  }

  private onMessage(data: WebSocket.RawData, isBinary: boolean): void {
    let response;
    try {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion typescript/no-base-to-string
      response = JSON.parse(isBinary ? data.toString() : (data as unknown as string)) as HassWebSocketResponse;
    } catch (error) {
      this.log.error(`Error parsing WebSocket message: ${getErrorMessage(error)}`);
      return;
    }
    // console.log(`Received WebSocket message:`, response);
    if (response.type === 'pong') {
      this.log.debug(`Home Assistant pong received with id ${response.id}`);
      /* v8 ignore next */
      if (this.pingTimeout) {
        clearTimeout(this.pingTimeout);
        this.pingTimeout = undefined;
        this.log.debug('Stopped ping timeout');
      }
      this.emit('pong', Buffer.from('Home Assistant pong received'));
    } else if (response.type === 'event') {
      if (!response.event) {
        const errorMessage = `WebSocket event response missing event data for id ${response.id}`;
        this.log.error(errorMessage);
        this.emit('error', errorMessage);
        return;
      }
      if (this.entitiesSubscriptionId !== null && response.id === this.entitiesSubscriptionId) {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        this.onEntitiesEvent(response.event as unknown as HassCompressedStatesEvent);
        return;
      }
      /* v8 ignore next */
      if (this.verbose) this.log.debug(`Event ${CYAN}${response.event.event_type}${db} received id ${CYAN}${response.id}${db}:${rs}\n${debugStringify(response.event)}`);
      if (response.event.event_type === 'state_changed') {
        const entity = this.hassEntities.get(response.event.data.entity_id);
        if (!entity) {
          this.log.debug(`Entity id ${CYAN}${response.event.data.entity_id}${db} not found processing event`);
          return;
        }
        /* v8 ignore next */
        if (response.event.data.old_state && response.event.data.new_state) {
          this.hassStates.set(response.event.data.new_state.entity_id, response.event.data.new_state);
          this.emit('event', entity.device_id, entity.entity_id, response.event.data.old_state, response.event.data.new_state);
        }
      } else if (response.event.event_type === 'call_service') {
        this.log.debug(`Event ${CYAN}${response.event.event_type}${db} received id ${CYAN}${response.id}${db}`);
        this.emit('call_service');
      } else if (response.event.event_type === 'core_config_updated') {
        this.log.debug(`Event ${CYAN}${response.event.event_type}${db} received id ${CYAN}${response.id}${db}`);
        clearTimeout(this.fetchTimeout);
        /* v8 ignore next cause is too long to test the fetch timeout in this case */
        this.fetchTimeout = setTimeout(() => void this.onFetchTimeout(), 5000).unref();
        this.fetchQueue.add('get_config');
      } else if (response.event.event_type === 'device_registry_updated') {
        this.log.debug(`Event ${CYAN}${response.event.event_type}${db} received id ${CYAN}${response.id}${db}`);
        clearTimeout(this.fetchTimeout);
        /* v8 ignore next cause is too long to test the fetch timeout in this case */
        this.fetchTimeout = setTimeout(() => void this.onFetchTimeout(), 5000).unref();
        this.fetchQueue.add('config/device_registry/list');
      } else if (response.event.event_type === 'entity_registry_updated') {
        this.log.debug(`Event ${CYAN}${response.event.event_type}${db} received id ${CYAN}${response.id}${db}`);
        clearTimeout(this.fetchTimeout);
        /* v8 ignore next cause is too long to test the fetch timeout in this case */
        this.fetchTimeout = setTimeout(() => void this.onFetchTimeout(), 5000).unref();
        this.fetchQueue.add('config/entity_registry/list');
      } else if (response.event.event_type === 'area_registry_updated') {
        this.log.debug(`Event ${CYAN}${response.event.event_type}${db} received id ${CYAN}${response.id}${db}`);
        clearTimeout(this.fetchTimeout);
        /* v8 ignore next cause is too long to test the fetch timeout in this case */
        this.fetchTimeout = setTimeout(() => void this.onFetchTimeout(), 5000).unref();
        this.fetchQueue.add('config/area_registry/list');
      } else if (response.event.event_type === 'label_registry_updated') {
        this.log.debug(`Event ${CYAN}${response.event.event_type}${db} received id ${CYAN}${response.id}${db}`);
        clearTimeout(this.fetchTimeout);
        /* v8 ignore next cause is too long to test the fetch timeout in this case */
        this.fetchTimeout = setTimeout(() => void this.onFetchTimeout(), 5000).unref();
        this.fetchQueue.add('config/label_registry/list');
      } else {
        /* v8 ignore next */
        if (this.debug) this.log.debug(`Unknown event type ${CYAN}${response.event.event_type}${db} received id ${CYAN}${response.id}${db}`);
      }
    }
  }

  private onClose(code: number, reason: Buffer): void {
    const closeMessage = `WebSocket connection closed. Code: ${code} Reason: ${reason.toString()}`;
    this.log.debug(closeMessage);
    this.connected = false;
    this.dataFetched = false;
    this.entitiesSubscriptionId = null;
    this.stopPing();
    this.emit('socket_closed', code, reason);
    this.emit('disconnected', `Code: ${code} Reason: ${reason.toString()}`);
    this.startReconnect();
  }

  /**
   * Handles an event of the subscribe_entities subscription.
   * It rebuilds the full states from the compressed states and diffs, updates hassStates and emits the 'event' event like a state_changed event.
   *
   * @param {HassCompressedStatesEvent} event - The compressed states event.
   */
  private onEntitiesEvent(event: HassCompressedStatesEvent): void {
    for (const [entityId, compressedState] of Object.entries(event.a ?? {})) {
      // Added entities: the initial snapshot sent after subscribing or an entity added after subscribing
      const oldState = this.hassStates.get(entityId);
      const newState = HomeAssistant.decompressState(entityId, compressedState);
      this.hassStates.set(entityId, newState);
      // Emit only when the state changed since the last known state (i.e. while the platform was not yet subscribed)
      if (oldState && (oldState.state !== newState.state || !deepEqual(oldState.attributes, newState.attributes))) this.emitEntityEvent(entityId, oldState, newState);
    }
    for (const [entityId, diff] of Object.entries(event.c ?? {})) {
      // Changed entities
      const oldState = this.hassStates.get(entityId);
      if (!oldState) {
        this.log.debug(`Entity id ${CYAN}${entityId}${db} has no previous state processing entities event`);
        continue;
      }
      const newState = HomeAssistant.applyStateDiff(oldState, diff);
      this.hassStates.set(entityId, newState);
      this.emitEntityEvent(entityId, oldState, newState);
    }
    for (const entityId of event.r ?? []) {
      // Removed entities
      this.log.debug(`Entity id ${CYAN}${entityId}${db} removed from Home Assistant`);
    }
  }

  /**
   * Emits the 'event' event for an entity of the subscribe_entities subscription.
   *
   * @param {string} entityId - The entity id.
   * @param {HassState} oldState - The previous state.
   * @param {HassState} newState - The new state.
   */
  private emitEntityEvent(entityId: string, oldState: HassState, newState: HassState): void {
    const entity = this.hassEntities.get(entityId);
    if (!entity) {
      this.log.debug(`Entity id ${CYAN}${entityId}${db} not found processing entities event`);
      return;
    }
    this.emit('event', entity.device_id, entity.entity_id, oldState, newState);
  }

  /**
   * Converts a Home Assistant timestamp in seconds to an ISO string.
   *
   * @param {number} timestamp - The timestamp in seconds.
   * @returns {string} The ISO string.
   */
  private static timestampToIso(timestamp: number): string {
    return new Date(timestamp * 1000).toISOString();
  }

  /**
   * Converts a compressed context of the subscribe_entities subscription to a full context.
   *
   * @param {HassCompressedContext} context - The compressed context.
   * @param {HassContext} [previous] - The previous context: the fields not present in the compressed context are taken from it.
   * @returns {HassContext} The full context.
   */
  private static decompressContext(context: HassCompressedContext, previous?: HassContext): HassContext {
    const base: HassContext = previous ?? { id: '', parent_id: null, user_id: null };
    return typeof context === 'string' ? { ...base, id: context } : { ...base, ...context };
  }

  /**
   * Converts a compressed state of the subscribe_entities subscription to a full state.
   *
   * @param {string} entityId - The entity id.
   * @param {HassCompressedState} compressedState - The compressed state.
   * @returns {HassState} The full state.
   */
  static decompressState(entityId: string, compressedState: HassCompressedState): HassState {
    const lastChanged = HomeAssistant.timestampToIso(compressedState.lc);
    const lastUpdated = compressedState.lu === undefined ? lastChanged : HomeAssistant.timestampToIso(compressedState.lu);
    return {
      entity_id: entityId,
      state: compressedState.s,
      attributes: { ...compressedState.a },
      last_changed: lastChanged,
      last_reported: lastUpdated,
      last_updated: lastUpdated,
      context: HomeAssistant.decompressContext(compressedState.c),
    };
  }

  /**
   * Applies a compressed state diff of the subscribe_entities subscription to a state. The previous state is not modified.
   *
   * @param {HassState} oldState - The previous state.
   * @param {HassCompressedStateDiff} diff - The compressed state diff.
   * @returns {HassState} The new state.
   */
  static applyStateDiff(oldState: HassState, diff: HassCompressedStateDiff): HassState {
    const additions = diff['+'] ?? {};
    const attributes = { ...oldState.attributes, ...additions.a };
    for (const key of diff['-']?.a ?? []) Reflect.deleteProperty(attributes, key);
    let lastChanged = oldState.last_changed;
    let lastUpdated = oldState.last_updated;
    if (additions.lc !== undefined) {
      lastChanged = HomeAssistant.timestampToIso(additions.lc);
      lastUpdated = lastChanged;
    } else if (additions.lu !== undefined) {
      lastUpdated = HomeAssistant.timestampToIso(additions.lu);
    }
    return {
      ...oldState,
      state: additions.s ?? oldState.state,
      attributes,
      last_changed: lastChanged,
      last_reported: lastUpdated,
      last_updated: lastUpdated,
      context: additions.c === undefined ? oldState.context : HomeAssistant.decompressContext(additions.c, oldState.context),
    };
  }

  private async onFetchTimeout(): Promise<void> {
    this.fetchTimeout = undefined;
    this.log.debug(`Fetch timeout reached, processing fetch queue of ${this.fetchQueue.size} fetch id(s)...`);
    for (const fetchId of this.fetchQueue) {
      this.log.debug(`Fetching ${CYAN}${fetchId}${db}...`);
      try {
        const data = await this.fetch(fetchId);
        this.log.debug(`Received data for ${CYAN}${fetchId}${db}`);
        /* v8 ignore next */
        if (fetchId === 'get_config') {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const config = data as HassConfig;
          this.log.debug(`Received config.`);
          this.hassConfig = config;
          HomeAssistant.hassConfig = this.hassConfig;
          this.emit('config', config);
        } else if (fetchId === 'config/device_registry/list') {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const devices = data as HassDevice[];
          this.log.debug(`Received ${devices.length} devices.`);
          devices.forEach((device) => this.hassDevices.set(device.id, device));
          this.emit('devices', devices);
        } else if (fetchId === 'config/entity_registry/list') {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const entities = data as HassEntity[];
          this.log.debug(`Received ${entities.length} entities.`);
          entities.forEach((entity) => this.hassEntities.set(entity.entity_id, entity));
          this.emit('entities', entities);
        } else if (fetchId === 'config/area_registry/list') {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const areas = data as HassArea[];
          this.log.debug(`Received ${areas.length} areas.`);
          areas.forEach((area) => this.hassAreas.set(area.area_id, area));
          this.emit('areas', areas);
        } else if (fetchId === 'config/label_registry/list') {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const labels = data as HassLabel[];
          this.log.debug(`Received ${labels.length} labels.`);
          labels.forEach((label) => this.hassLabels.set(label.label_id, label));
          this.emit('labels', labels);
        }
      } catch (error) {
        this.log.error(`Error fetching ${CYAN}${fetchId}${er}: ${getErrorMessage(error)}`);
      }
      this.fetchQueue.delete(fetchId);
    }
  }

  /**
   * Connects to Home Assistant WebSocket API. It establishes a WebSocket connection and authenticates.
   *
   * @returns {Promise<string>} - A Promise that resolves to the HA version when the connection is established and authenticated, or rejects with an error if the connection fails.
   * @throws {Error} - Throws an error if already connected or if there is an error during connection or authentication.
   */
  // oxlint-disable-next-line typescript/promise-function-async
  connect(): Promise<string> {
    return new Promise((resolve, reject) => {
      if (this.connected) {
        return reject(new Error('Already connected to Home Assistant'));
      }

      try {
        this.log.info(`Connecting to Home Assistant on ${this.wsUrl}...`);

        if (this.wsUrl.startsWith('ws://')) {
          this.ws = new WebSocket(this.wsUrl + '/api/websocket');
        } else if (this.wsUrl.startsWith('wss://')) {
          // oxlint-disable-next-line typescript/no-unnecessary-type-arguments
          let ca: string | Buffer<ArrayBufferLike> | (string | Buffer<ArrayBufferLike>)[] | undefined;
          // Load the CA certificate if provided
          if (this.certificatePath) {
            this.log.debug(`Loading CA certificate from ${this.certificatePath}...`);
            ca = readFileSync(this.certificatePath); // Load CA certificate from the provided path
            this.log.debug(`CA certificate loaded successfully`);
          }
          // Node's `ws` reads `ca`/`rejectUnauthorized` as top-level options (same shape as `https.request`).
          // Bun's native WebSocket implementation, which `ws` delegates to when running on Bun, only reads
          // TLS options nested under `tls` and silently ignores the top-level ones. Passing both shapes at
          // once keeps this working identically on Node and Bun without runtime detection: each runtime
          // reads the fields it understands and ignores the other.
          const wsOptions: WebSocket.ClientOptions & { tls?: { ca?: typeof ca; rejectUnauthorized?: boolean } } = {
            ca,
            rejectUnauthorized: this.rejectUnauthorized,
            tls: { ca, rejectUnauthorized: this.rejectUnauthorized },
          };
          this.ws = new WebSocket(this.wsUrl + '/api/websocket', wsOptions);
        } else {
          return reject(new Error(`Invalid WebSocket URL: ${this.wsUrl}. It must start with ws:// or wss://`));
        }

        // Add the event listeners
        this.ws.on('open', this.onOpen.bind(this));
        this.ws.on('ping', this.onPing.bind(this));
        this.ws.on('pong', this.onPong.bind(this));
        this.ws.on('close', this.onClose.bind(this));

        this.ws.onerror = (event: ErrorEvent): void => {
          this.log.error(`WebSocket error: ${event.message}`);
          this.emit('error', `WebSocket error: ${event.message}`);
          return reject(new Error(`WebSocket error: ${event.message}`));
        };

        this.ws.onmessage = (event: WebSocket.MessageEvent): void => {
          let response;
          try {
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion typescript/no-base-to-string
            response = JSON.parse(event.data.toString()) as HassWebSocketResponse;
          } catch (error) {
            return reject(new Error(`Error parsing WebSocket message: ${getErrorMessage(error)}`));
          }
          // console.log(`Received WebSocket message:`, response);
          /* v8 ignore next */
          if (response.type === 'auth_required') {
            this.log.debug(`Authentication required: ${debugStringify(response)}`);
            this.log.debug('Authentication required. Sending auth message...');
            this.ws?.send(
              JSON.stringify({
                type: 'auth',
                access_token: this.wsAccessToken,
              }),
            );
          } else if (response.type === 'auth_ok') {
            // Handle successful authentication
            this.log.debug(`Authenticated successfully: ${debugStringify(response)}`);
            this.log.debug(`Authenticated successfully with Home Assistant v. ${response.ha_version}`);
            this.connected = true;
            this.reconnectRetry = 1; // Reset the reconnect retry count

            // Add the message event listeners
            if (this.ws) this.ws.onmessage = null; // Clear the current onmessage handler to avoid duplicate processing
            this.ws?.on('message', this.onMessage.bind(this)); // Set the new onmessage handler
            if (this.ws) this.ws.onerror = null; // Clear the current onerror handler to avoid duplicate processing
            this.ws?.on('error', this.onError.bind(this)); // Set the new onerror handler

            // Start ping interval
            this.startPing();
            this.emit('connected', response.ha_version);
            return resolve(response.ha_version);
          }
        };
      } catch (error) {
        const errorMessage = `WebSocket error connecting to Home Assistant: ${getErrorMessage(error)}`;
        this.log.debug(errorMessage);
        return reject(new Error(errorMessage));
      }
    });
  }

  /**
   * Starts the ping interval to keep the WebSocket connection alive.
   * Logs an error if the ping interval is already started.
   */
  private startPing(): void {
    if (this.pingInterval) {
      this.log.debug('Ping interval already started');
      return;
    }
    this.log.debug('Starting ping interval...');
    this.pingInterval = setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        this.log.error('WebSocket not open sending ping. Closing connection...');
        // oxlint-disable-next-line no-empty-function
        void this.close().catch(/* v8 ignore next */ () => {});
        return;
      }
      this.log.debug(`Sending WebSocket ping...`);
      this.ws.ping();
      this.log.debug(`Sending Home Assistant ping id ${this.requestId}...`);
      this.ws.send(
        JSON.stringify({
          id: this.requestId++,
          type: 'ping',
        }),
      );
      this.log.debug('Starting ping timeout...');
      this.pingTimeout = setTimeout(() => {
        this.log.error('Ping timeout. Closing connection...');
        // oxlint-disable-next-line no-empty-function
        void this.close().catch(/* v8 ignore next */ () => {});
        this.startReconnect();
      }, this.pingTimeoutTime).unref();
      this.log.debug('Started ping timeout');
    }, this.pingIntervalTime).unref();
    this.log.debug('Started ping interval');
  }

  /**
   * Stops the ping interval and clears any pending timeouts.
   */
  private stopPing(): void {
    this.log.debug('Stopping ping interval...');
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = undefined;
    }
    this.log.debug('Stopped ping interval');
    this.log.debug('Stopping ping timeout...');
    if (this.pingTimeout) {
      clearTimeout(this.pingTimeout);
      this.pingTimeout = undefined;
    }
    this.log.debug('Stopped ping timeout');
  }

  /**
   * Start the reconnection timeout if reconnectTimeoutTime and reconnectRetries are set in the config.
   */
  private startReconnect(): void {
    if (this.reconnectTimeout) {
      this.log.debug(`Reconnecting already in progress.`);
      return;
    }
    if (this.reconnectTimeoutTime && this.reconnectRetry <= this.reconnectRetries) {
      this.log.notice(`Reconnecting in ${this.reconnectTimeoutTime / 1000} seconds...`);
      this.reconnectTimeout = setTimeout(() => {
        const attempt = this.reconnectRetry;
        this.log.notice(`Reconnecting attempt ${attempt} of ${this.reconnectRetries}...`);
        void this.connect().catch((error: unknown) => {
          this.log.debug(`Reconnection attempt ${attempt} failed: ${getErrorMessage(error)}`);
        });
        this.reconnectRetry++;
        this.reconnectTimeout = undefined;
      }, this.reconnectTimeoutTime).unref();
    } else {
      this.log.error('Restart the plugin to reconnect.');
    }
  }

  /**
   * Stops the ping interval, closes the WebSocket connection to Home Assistant and emits a 'disconnected' event.
   *
   * @param {number} [code] - The WebSocket close code. Default is 1000 (Normal closure).
   * @param {string} [reason] - The reason for closing the connection. Default is 'Normal closure'.
   * @returns {Promise<void>} - A Promise that resolves when the connection is closed or rejects with an error if the connection could not be closed.
   */
  // oxlint-disable-next-line typescript/promise-function-async
  close(code: number = 1000, reason: string = 'Normal closure'): Promise<void> {
    return new Promise((resolve, reject) => {
      this.log.info('Closing Home Assistant connection...');
      let timer: NodeJS.Timeout | undefined;

      this.stopPing();
      if (this.reconnectTimeout) {
        clearTimeout(this.reconnectTimeout);
        this.reconnectTimeout = undefined;
      }

      const cleanup = (): void => {
        clearTimeout(timer);
        this.ws?.removeAllListeners();
        this.ws = null;
        this.connected = false;
        this.dataFetched = false;
        this.entitiesSubscriptionId = null;
        this.emit('disconnected', 'WebSocket connection closed');
        this.log.info('Home Assistant connection closed');
      };

      timer = setTimeout(() => {
        const message = `Close did not complete before the timeout of ${this.#responseTimeout} ms`;
        this.log.debug(message);
        cleanup();
        return reject(new Error(message));
      }, this.#responseTimeout).unref();

      const onClose = (): void => {
        this.log.debug('Close received closed event from Home Assistant');
        this.emit('socket_closed', code, Buffer.from(reason));
        cleanup();
        return resolve();
      };

      const onError = (): void => {
        const message = 'Close received error event while closing connection to Home Assistant';
        this.log.debug(message);
        cleanup();
        return reject(new Error(message));
      };

      if (this.ws) {
        this.ws.removeAllListeners();
        this.ws.onclose = onClose;
        this.ws.onerror = onError;
      }

      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.log.debug('Close websocket is open, closing...');
        this.ws.close(code, reason);
      } else {
        this.log.debug('Close websocket is not open, resolving...');
        cleanup();
        return resolve();
      }
    });
  }

  /**
   * Fetches the initial data from Home Assistant.
   *
   * This method retrieves:
   * - config
   * - services
   * - devices
   * - entities
   * - states
   * - areas
   * - labels
   *
   * Each request is retried with a growing timeout (see fetchWithRetry). The dataFetched property is true only when all the requests completed.
   *
   * @returns {Promise<void>} - A Promise that resolves when all the data is fetched.
   * @throws {Error} - Throws the error of the first request that failed all its attempts.
   */
  async fetchData(): Promise<void> {
    this.dataFetched = false;
    this.log.debug('Fetching initial data from Home Assistant...');

    this.hassConfig = await this.fetchWithRetry<HassConfig>('get_config');
    HomeAssistant.hassConfig = this.hassConfig;
    this.log.debug('Received config.');
    this.emit('config', this.hassConfig);

    // Poll the core state every second until it is RUNNING, up to 100 times. Each poll can be retried by fetchWithRetry, so the wait can last more than 100 seconds
    let retries = 1;
    while (this.hassConfig.state !== 'RUNNING' && retries <= 100) {
      this.log.debug(`State is ${CYAN}${this.hassConfig.state}${db}. Waiting (${retries}/100) for Home Assistant to be RUNNING...`);
      retries += 1;
      await wait(1000);
      this.hassConfig = await this.fetchWithRetry<HassConfig>('get_config');
      HomeAssistant.hassConfig = this.hassConfig;
      this.emit('config', this.hassConfig);
    }

    this.hassServices = await this.fetchWithRetry<HassServices>('get_services');
    this.log.debug('Received services.');
    this.emit('services', this.hassServices);

    const devices = await this.fetchWithRetry<HassDevice[]>('config/device_registry/list');
    devices.forEach((device: HassDevice) => this.hassDevices.set(device.id, device));
    this.log.debug(`Received ${devices.length} devices.`);
    this.emit('devices', devices);

    const entities = await this.fetchWithRetry<HassEntity[]>('config/entity_registry/list');
    entities.forEach((entity: HassEntity) => this.hassEntities.set(entity.entity_id, entity));
    this.log.debug(`Received ${entities.length} entities.`);
    this.emit('entities', entities);

    const states = await this.fetchWithRetry<HassState[]>('get_states');
    states.forEach((state: HassState) => this.hassStates.set(state.entity_id, state));
    this.log.debug(`Received ${states.length} states.`);
    this.emit('states', states);

    const areas = await this.fetchWithRetry<HassArea[]>('config/area_registry/list');
    areas.forEach((area: HassArea) => this.hassAreas.set(area.area_id, area));
    this.log.debug(`Received ${areas.length} areas.`);
    this.emit('areas', areas);

    const labels = await this.fetchWithRetry<HassLabel[]>('config/label_registry/list');
    labels.forEach((label: HassLabel) => this.hassLabels.set(label.label_id, label));
    this.log.debug(`Received ${labels.length} labels.`);
    this.emit('labels', labels);

    this.dataFetched = true;
    this.log.debug('Initial data fetched successfully.');
  }

  /**
   * Sends a request to Home Assistant and retries it when it fails while still connected.
   * The timeout of each attempt is the response timeout multiplied by the attempt number, and the wait before the next attempt is one second multiplied by the attempt number.
   *
   * @template T - The type of the response.
   * @param {string} type - The type of request to send.
   * @returns {Promise<T>} - A Promise that resolves with the response from Home Assistant.
   * @throws {Error} - Throws the error of the last attempt, or of the first one if the connection is lost.
   */
  private async fetchWithRetry<T>(type: string): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.fetch<T>(type, this.#responseTimeout * attempt);
      } catch (error) {
        if (attempt >= this.fetchRetries || !this.connected) throw error;
        this.log.warn(`Fetch type ${type} attempt ${attempt} of ${this.fetchRetries} failed: ${getErrorMessage(error)}. Retrying in ${attempt} seconds...`);
        await wait(1000 * attempt);
      }
    }
  }

  /**
   * Sends a request to Home Assistant and waits for a response.
   *
   * @template T - The type of the response. Defaults to unknown.
   * @param {string} type - The type of request to send.
   * @param {number} [timeout] - The response timeout in milliseconds. Defaults to the responseTimeout property.
   * @returns {Promise<T>} - A Promise that resolves with the response from Home Assistant or rejects with an error.
   * @example
   * fetch('get_states')
   *   .then(response => {
   *     console.log('Received response:', response);
   *   })
   *   .catch(error => {
   *     console.error('Error:', error);
   *   });
   */
  // oxlint-disable-next-line typescript/promise-function-async
  fetch<T = unknown>(type: string, timeout: number = this.#responseTimeout): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        return reject(new Error('Fetch error: not connected to Home Assistant'));
      }
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return reject(new Error('Fetch error: WebSocket not open'));
      }

      const requestId = this.requestId++;

      const timer = setTimeout(() => {
        // oxlint-disable-next-line no-use-before-define
        this.ws?.removeEventListener('message', handleMessage);
        return reject(new Error(`Fetch type ${type} id ${requestId} did not complete before the timeout`));
      }, timeout).unref();

      const handleMessage = (event: WebSocket.MessageEvent): void => {
        try {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion typescript/no-base-to-string
          const response = JSON.parse(event.data.toString()) as HassWebSocketResponseFetch;
          /* v8 ignore next */
          if (response.type === 'result' && response.id === requestId) {
            clearTimeout(timer);
            this.ws?.removeEventListener('message', handleMessage);
            if (response.success) {
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion
              return resolve(response.result as T);
            } else {
              // console.error(`Fetch error:`, response);
              return reject(new Error(response.error?.message));
            }
          }
        } catch (error) {
          clearTimeout(timer);
          this.ws?.removeEventListener('message', handleMessage);
          reject(error);
        }
      };

      this.ws.addEventListener('message', handleMessage);

      this.log.debug(`Fetching ${CYAN}${type}${db} with id ${CYAN}${requestId}${db} and timeout ${CYAN}${timeout}${db} ms ...`);
      this.ws.send(JSON.stringify({ id: requestId, type }));
    });
  }

  /**
   * Sends a "subscribe_events" request to Home Assistant and waits for a response.
   *
   * @param {string | undefined} event - The event to subscribe to or all events if not specified.
   * @returns {Promise<number>} - A Promise that resolves with the subscribe id from Home Assistant or rejects with an error.
   * @example subscribe('state_changed')
   *   .then(response => {
   *     console.log('Received response subscription id:', response);
   *   })
   *   .catch(error => {
   *     console.error('Error subscribing:', error);
   *   });
   */
  // oxlint-disable-next-line typescript/promise-function-async
  subscribe(event?: string): Promise<number> {
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        return reject(new Error('Subscribe error: not connected to Home Assistant'));
      }
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return reject(new Error('Subscribe error: WebSocket not open'));
      }

      const requestId = this.requestId++;

      const timer = setTimeout(() => {
        // oxlint-disable-next-line no-use-before-define
        this.ws?.removeEventListener('message', handleMessage);
        return reject(new Error(`Subscribe event ${event} id ${requestId} did not complete before the timeout`));
      }, this.#responseTimeout).unref();

      const handleMessage = (event: WebSocket.MessageEvent): void => {
        try {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion typescript/no-base-to-string
          const response = JSON.parse(event.data.toString()) as HassWebSocketResponseResult;
          /* v8 ignore next */
          if (response.type === 'result' && response.id === requestId) {
            clearTimeout(timer);
            this.ws?.removeEventListener('message', handleMessage);
            if (response.success) {
              this.log.debug(`Subscribed successfully with id ${CYAN}${requestId}${db}`);
              return resolve(response.id);
            } else {
              return reject(new Error(response.error?.message));
            }
          }
        } catch (error) {
          clearTimeout(timer);
          this.ws?.removeEventListener('message', handleMessage);
          reject(error);
        }
      };

      this.ws.addEventListener('message', handleMessage);

      this.log.debug(`Subscribing to ${CYAN}${event ?? 'all events'}${db} with id ${CYAN}${requestId}${db} and timeout ${CYAN}${this.#responseTimeout}${db} ms ...`);
      this.ws.send(
        JSON.stringify({
          id: requestId,
          type: 'subscribe_events',
          event_type: event,
        }),
      );
    });
  }

  /**
   * Sends a "subscribe_events" request to Home Assistant and waits for a response.
   *
   * @param {number} subscriptionId - The subscription id to unsubscribe from.
   * @returns {Promise<void>} - A Promise that resolves or rejects with an error.
   * @example unsubscribe('state_changed')
   *    .then(() => {
   *      console.log('Unsubscribed successfully');
   *    })
   *    .catch(error => {
   *      console.error('Error unsubscribing:', error);
   *    });
   */
  // oxlint-disable-next-line typescript/promise-function-async
  unsubscribe(subscriptionId: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        return reject(new Error('Unsubscribe error: not connected to Home Assistant'));
      }
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return reject(new Error('Unsubscribe error: WebSocket not open'));
      }

      const requestId = this.requestId++;

      const timer = setTimeout(() => {
        // oxlint-disable-next-line no-use-before-define
        this.ws?.removeEventListener('message', handleMessage);
        return reject(new Error(`Unsubscribe subscription ${subscriptionId} id ${requestId} did not complete before the timeout`));
      }, this.#responseTimeout).unref();

      const handleMessage = (event: WebSocket.MessageEvent): void => {
        try {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion typescript/no-base-to-string
          const response = JSON.parse(event.data.toString()) as HassWebSocketResponseResult;
          /* v8 ignore next */
          if (response.type === 'result' && response.id === requestId) {
            clearTimeout(timer);
            this.ws?.removeEventListener('message', handleMessage);
            if (response.success) {
              this.log.debug(`Unsubscribed successfully with id ${CYAN}${requestId}${db}`);
              return resolve();
            } else {
              return reject(new Error(response.error?.message));
            }
          }
        } catch (error) {
          clearTimeout(timer);
          this.ws?.removeEventListener('message', handleMessage);
          reject(error);
        }
      };

      this.ws.addEventListener('message', handleMessage);

      this.log.debug(`Unsubscribing from subscription ${CYAN}${subscriptionId}${db} with id ${CYAN}${requestId}${db} and timeout ${CYAN}${this.#responseTimeout}${db} ms ...`);
      this.ws.send(
        JSON.stringify({
          id: requestId,
          type: 'unsubscribe_events',
          subscription: subscriptionId,
        }),
      );
    });
  }

  /**
   * Sends a "subscribe_entities" request to Home Assistant and waits for a response.
   * Home Assistant sends the current state of the entities and then only the changes of these entities, in a compressed format.
   * Any previous subscribe_entities subscription is unsubscribed.
   *
   * @param {string[]} entityIds - The entity ids to subscribe to.
   * @returns {Promise<number>} - A Promise that resolves with the subscription id or rejects with an error.
   * @example subscribeEntities(['light.living_room', 'switch.kitchen'])
   *   .then(id => {
   *     console.log('Received response subscription id:', id);
   *   })
   *   .catch(error => {
   *     console.error('Error subscribing:', error);
   *   });
   */
  // oxlint-disable-next-line typescript/promise-function-async
  subscribeEntities(entityIds: string[]): Promise<number> {
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        return reject(new Error('Subscribe entities error: not connected to Home Assistant'));
      }
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return reject(new Error('Subscribe entities error: WebSocket not open'));
      }

      const previousSubscriptionId = this.entitiesSubscriptionId;
      const requestId = this.requestId++;
      // Set the subscription id before sending the request: the first event (the current states) can be processed before the response promise resolves.
      this.entitiesSubscriptionId = requestId;
      // Restore the previous subscription id when this request fails, unless a newer request replaced it meanwhile.
      const restorePreviousSubscription = (): void => {
        if (this.entitiesSubscriptionId === requestId) this.entitiesSubscriptionId = previousSubscriptionId;
      };

      const timer = setTimeout(() => {
        // oxlint-disable-next-line no-use-before-define
        this.ws?.removeEventListener('message', handleMessage);
        restorePreviousSubscription();
        return reject(new Error(`Subscribe entities id ${requestId} did not complete before the timeout`));
      }, this.#responseTimeout).unref();

      const handleMessage = (event: WebSocket.MessageEvent): void => {
        try {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion typescript/no-base-to-string
          const response = JSON.parse(event.data.toString()) as HassWebSocketResponseResult;
          /* v8 ignore next */
          if (response.type === 'result' && response.id === requestId) {
            clearTimeout(timer);
            this.ws?.removeEventListener('message', handleMessage);
            if (response.success) {
              this.log.debug(`Subscribed to ${CYAN}${entityIds.length}${db} entities successfully with id ${CYAN}${requestId}${db}`);
              // Unsubscribe the previous subscription without waiting
              if (previousSubscriptionId !== null) {
                this.unsubscribe(previousSubscriptionId).catch((error: unknown) => {
                  this.log.debug(`Error unsubscribing from entities subscription ${CYAN}${previousSubscriptionId}${db}: ${getErrorMessage(error)}`);
                });
              }
              return resolve(response.id);
            } else {
              restorePreviousSubscription();
              return reject(new Error(response.error?.message));
            }
          }
        } catch (error) {
          clearTimeout(timer);
          this.ws?.removeEventListener('message', handleMessage);
          restorePreviousSubscription();
          reject(error);
        }
      };

      this.ws.addEventListener('message', handleMessage);

      this.log.debug(`Subscribing to ${CYAN}${entityIds.length}${db} entities with id ${CYAN}${requestId}${db} and timeout ${CYAN}${this.#responseTimeout}${db} ms ...`);
      this.ws.send(
        JSON.stringify({
          id: requestId,
          type: 'subscribe_entities',
          entity_ids: entityIds,
        }),
      );
    });
  }

  /**
   * Sends async command to a specified Home Assistant service for a specific entity and waits for a response.
   *
   * @param {string} domain - The domain of the Home Assistant service.
   * @param {string} service - The service to call on the Home Assistant domain.
   * @param {string} entityId - The ID of the entity to target with the command.
   * @param {Record<string, any>} [serviceData] - Optional additional data to send with the command.
   *
   * @returns {Promise<any>} - A Promise that resolves with the response from Home Assistant or rejects with an error.
   *
   * @example <caption>Example usage of the callService method.</caption>
   * await this.callService('switch', 'toggle', 'switch.living_room');
   * await this.callService('light', 'turn_on', 'light.living_room', { brightness: 255 });
   */
  // oxlint-disable-next-line typescript/promise-function-async
  callService(domain: string, service: string, entityId: string, serviceData: Record<string, HomeAssistantPrimitive> = {}): Promise<{ context: HassContext; response: unknown }> {
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        return reject(new Error('CallService error: not connected to Home Assistant'));
      }
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return reject(new Error('CallService error: WebSocket not open'));
      }

      const requestId = this.requestId++;

      const timer = setTimeout(() => {
        // oxlint-disable-next-line no-use-before-define
        this.ws?.removeEventListener('message', handleMessage);
        return reject(new Error(`CallService service ${domain}.${service} entity ${entityId} id ${requestId} did not complete before the timeout`));
      }, this.#responseTimeout).unref();

      const handleMessage = (event: WebSocket.MessageEvent): void => {
        try {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion typescript/no-base-to-string
          const response = JSON.parse(event.data.toString()) as HassWebSocketResponseCallService;
          if (response.type === 'result' && response.id === requestId) {
            clearTimeout(timer);
            this.ws?.removeEventListener('message', handleMessage);
            if (response.success) {
              return resolve(response.result);
            } else {
              return reject(new Error(response.error?.message));
            }
          }
        } catch (error) {
          clearTimeout(timer);
          this.ws?.removeEventListener('message', handleMessage);
          reject(error);
        }
      };

      this.ws.addEventListener('message', handleMessage);

      this.log.debug(
        `Calling service ${CYAN}${domain}.${service}${db} for entity ${CYAN}${entityId}${db} with ${debugStringify(serviceData)}${db} id ${CYAN}${requestId}${db} and timeout ${CYAN}${this.#responseTimeout}${db} ms ...`,
      );
      this.ws.send(
        JSON.stringify({
          id: requestId, // Unique message ID
          type: 'call_service',
          domain, // Domain of the entity (e.g., light, switch, media_player, etc.)
          service, // The specific service to call (e.g., turn_on, turn_off)
          service_data: {
            // entity_id: entityId, // The entity_id of the device (e.g., light.living_room)
            ...serviceData, // Additional data to send with the command
          },
          target: {
            entity_id: entityId, // Optional target entity_id to send the command to, if not provided it will use the service_data entity_id
          },
          // return_response: true, // Must be included for service actions that return response data. Fails for service actions that return response data.
        }),
      );
    });
  }
}
