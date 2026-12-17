/**
 * @file vitest/homeAssistant.entities.test.ts
 * @description This file contains the tests for the subscribe_entities support of the class HomeAssistant.
 */

const NAME = 'HomeAssistantEntities';

/**
 * WARNING!!!
 * The tests in this unit are supposed to run sequentially because they depend on the previous state.
 */

import { CYAN, db, LogLevel } from 'matterbridge/logger';
import { loggerLogSpy, setupTest } from 'matterbridge/test-utils/vitest';
import { wait } from 'matterbridge/utils';
import { type WebSocket, WebSocketServer } from 'ws';

import type { HassCompressedState, HassCompressedStatesEvent, HassEntity, HassState } from '../src/haTypes.js';
import { HomeAssistant } from '../src/homeAssistant.js';

// Setup the test environment
await setupTest(NAME, false);
process.argv = ['node', 'homeAssistant.entities.test.js'];

describe('HomeAssistant subscribe_entities', () => {
  let server: WebSocketServer;
  let serverSocket: WebSocket | undefined;
  let homeAssistant: HomeAssistant;
  const port = 8682;
  const wsUrl = `ws://localhost:${port}`;
  const apiPath = '/api/websocket';
  const accessToken = 'testAccessToken';

  /** Compressed states sent by the server in the initial snapshot */
  const serverStates: Record<string, HassCompressedState> = {
    'light.living': { s: 'on', a: { brightness: 100, friendly_name: 'Living' } as unknown as HassState['attributes'], c: 'ctx1', lc: 1700000000, lu: 1700000010 },
    'switch.kitchen': { s: 'off', a: { friendly_name: 'Kitchen' } as unknown as HassState['attributes'], c: { id: 'ctx2', parent_id: 'parent2', user_id: null }, lc: 1700000000 },
    'switch.unchanged': { s: 'on', a: { friendly_name: 'Unchanged' } as unknown as HassState['attributes'], c: 'ctx3', lc: 1700000000 },
    'switch.attributes': { s: 'on', a: { friendly_name: 'Attributes changed' } as unknown as HassState['attributes'], c: 'ctx4', lc: 1700000000 },
    'switch.unregistered': { s: 'on', a: {} as unknown as HassState['attributes'], c: 'ctx5', lc: 1700000000 },
  };
  /** Subscriptions unsubscribed by the client */
  const unsubscribed: number[] = [];
  let failUnsubscribe = false;

  const state = (entityId: string, value: string, attributes: Record<string, unknown>): HassState =>
    ({
      entity_id: entityId,
      state: value,
      attributes,
      last_changed: '2023-11-14T22:13:20.000Z',
      last_reported: '2023-11-14T22:13:20.000Z',
      last_updated: '2023-11-14T22:13:20.000Z',
      context: { id: 'old', parent_id: 'oldParent', user_id: 'oldUser' },
    }) as unknown as HassState;

  const sendEvent = (id: number, event: HassCompressedStatesEvent): void => {
    serverSocket?.send(JSON.stringify({ id, type: 'event', event }));
  };

  beforeAll(async () => {
    server = new WebSocketServer({ port, path: apiPath });
    server.on('connection', (ws) => {
      serverSocket = ws;
      ws.send(JSON.stringify({ type: 'auth_required' }));
      ws.on('message', (message) => {
        // oxlint-disable-next-line typescript/no-base-to-string -- message is always a Buffer for JSON text frames
        const msg = JSON.parse(message.toString());
        if (msg.type === 'auth' && msg.access_token === accessToken) {
          ws.send(JSON.stringify({ type: 'auth_ok', ha_version: '2026.12.0' }));
        } else if (msg.type === 'subscribe_entities') {
          const entityIds: string[] = msg.entity_ids;
          if (entityIds.includes('error')) {
            ws.send(JSON.stringify({ id: msg.id, type: 'result', success: false, error: { code: 'invalid_format', message: 'Not a valid entity id' } }));
          } else if (entityIds.includes('notajson')) {
            ws.send('notajson');
          } else if (entityIds.includes('noresponse')) {
            // No response to test the timeout
          } else {
            ws.send(JSON.stringify({ id: msg.id, type: 'result', success: true, result: null }));
            const added: Record<string, HassCompressedState> = {};
            for (const entityId of entityIds) if (serverStates[entityId]) added[entityId] = serverStates[entityId];
            ws.send(JSON.stringify({ id: msg.id, type: 'event', event: { a: added } }));
          }
        } else if (msg.type === 'unsubscribe_events') {
          unsubscribed.push(msg.subscription);
          if (failUnsubscribe) ws.send(JSON.stringify({ id: msg.id, type: 'result', success: false, error: { code: 'not_found', message: 'Subscription not found' } }));
          else ws.send(JSON.stringify({ id: msg.id, type: 'result', success: true, result: null }));
        }
      });
    });
    await new Promise<void>((resolve) => {
      server.on('listening', () => resolve());
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    for (const client of server.clients) client.terminate();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('should connect to Home Assistant', async () => {
    homeAssistant = new HomeAssistant(wsUrl, accessToken, 60, 10);
    await homeAssistant.connect();
    expect(homeAssistant.connected).toBe(true);
    expect(homeAssistant.entitiesSubscriptionId).toBeNull();
    for (const entityId of ['light.living', 'switch.kitchen', 'switch.unchanged', 'switch.attributes']) {
      homeAssistant.hassEntities.set(entityId, { entity_id: entityId, device_id: entityId === 'light.living' ? 'device1' : null } as unknown as HassEntity);
    }
  });

  it('should reject when not connected', async () => {
    homeAssistant.connected = false;
    await expect(homeAssistant.subscribeEntities(['light.living'])).rejects.toThrow('Subscribe entities error: not connected to Home Assistant');
    homeAssistant.connected = true;
    expect(homeAssistant.entitiesSubscriptionId).toBeNull();
  });

  it('should subscribe and process the initial states', async () => {
    // Last known states before the subscription
    homeAssistant.hassStates.set('light.living', state('light.living', 'off', { brightness: 100, friendly_name: 'Living' }));
    homeAssistant.hassStates.set('switch.unchanged', state('switch.unchanged', 'on', { friendly_name: 'Unchanged' }));
    homeAssistant.hassStates.set('switch.attributes', state('switch.attributes', 'on', { friendly_name: 'Old name' }));
    homeAssistant.hassStates.set('switch.unregistered', state('switch.unregistered', 'off', {}));
    homeAssistant.hassStates.delete('switch.kitchen');

    const events: [string | null, string, HassState, HassState][] = [];
    homeAssistant.on('event', (deviceId, entityId, oldState, newState) => events.push([deviceId, entityId, oldState, newState]));

    const id = await homeAssistant.subscribeEntities(['light.living', 'switch.kitchen', 'switch.unchanged', 'switch.attributes', 'switch.unregistered']);
    await wait(100);
    expect(homeAssistant.entitiesSubscriptionId).toBe(id);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      `Subscribing to ${CYAN}5${db} entities with id ${CYAN}${id}${db} and timeout ${CYAN}${homeAssistant.responseTimeout}${db} ms ...`,
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Subscribed to ${CYAN}5${db} entities successfully with id ${CYAN}${id}${db}`);

    // Only the states changed since the last known state are emitted
    expect(events.map((e) => e[1])).toEqual(['light.living', 'switch.attributes']);
    expect(events[0][0]).toBe('device1');
    expect(events[0][2].state).toBe('off');
    expect(events[0][3]).toEqual({
      entity_id: 'light.living',
      state: 'on',
      attributes: { brightness: 100, friendly_name: 'Living' },
      last_changed: new Date(1700000000 * 1000).toISOString(),
      last_reported: new Date(1700000010 * 1000).toISOString(),
      last_updated: new Date(1700000010 * 1000).toISOString(),
      context: { id: 'ctx1', parent_id: null, user_id: null },
    });
    expect(events[1][0]).toBeNull();

    // The states without a previous state are stored without emitting an event
    expect(homeAssistant.hassStates.get('switch.kitchen')).toEqual({
      entity_id: 'switch.kitchen',
      state: 'off',
      attributes: { friendly_name: 'Kitchen' },
      last_changed: new Date(1700000000 * 1000).toISOString(),
      last_reported: new Date(1700000000 * 1000).toISOString(),
      last_updated: new Date(1700000000 * 1000).toISOString(),
      context: { id: 'ctx2', parent_id: 'parent2', user_id: null },
    });

    // The changed entity not in the entity registry is stored but not emitted
    expect(homeAssistant.hassStates.get('switch.unregistered')?.state).toBe('on');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Entity id ${CYAN}switch.unregistered${db} not found processing entities event`);
    homeAssistant.removeAllListeners('event');
  });

  it('should apply the state diffs', async () => {
    const id = Number(homeAssistant.entitiesSubscriptionId);
    const oldState = homeAssistant.hassStates.get('light.living');
    const events: [string | null, string, HassState, HassState][] = [];
    homeAssistant.on('event', (deviceId, entityId, old, current) => events.push([deviceId, entityId, old, current]));

    // State, attributes, last_changed and context id changed, one attribute removed
    sendEvent(id, {
      c: { 'light.living': { '+': { s: 'off', a: { color_mode: 'onoff' } as unknown as HassState['attributes'], lc: 1700000100, c: 'ctx10' }, '-': { a: ['brightness'] } } },
    });
    await wait(100);
    expect(events).toHaveLength(1);
    expect(events[0][0]).toBe('device1');
    expect(events[0][2]).toBe(oldState);
    expect(oldState?.state).toBe('on'); // The previous state is not modified
    expect(oldState?.attributes).toEqual({ brightness: 100, friendly_name: 'Living' });
    expect(events[0][3]).toEqual({
      entity_id: 'light.living',
      state: 'off',
      attributes: { friendly_name: 'Living', color_mode: 'onoff' },
      last_changed: new Date(1700000100 * 1000).toISOString(),
      last_reported: new Date(1700000100 * 1000).toISOString(),
      last_updated: new Date(1700000100 * 1000).toISOString(),
      context: { id: 'ctx10', parent_id: null, user_id: null },
    });
    expect(homeAssistant.hassStates.get('light.living')).toBe(events[0][3]);

    // Only last_updated and context user_id changed
    sendEvent(id, { c: { 'switch.kitchen': { '+': { lu: 1700000200, c: { user_id: 'user1' } } } } });
    await wait(100);
    expect(events).toHaveLength(2);
    expect(events[1][3]).toEqual({
      entity_id: 'switch.kitchen',
      state: 'off',
      attributes: { friendly_name: 'Kitchen' },
      last_changed: new Date(1700000000 * 1000).toISOString(),
      last_reported: new Date(1700000200 * 1000).toISOString(),
      last_updated: new Date(1700000200 * 1000).toISOString(),
      context: { id: 'ctx2', parent_id: 'parent2', user_id: 'user1' },
    });

    // Empty diff, entity without a previous state, removed entity and entity added after the subscription
    sendEvent(id, {
      c: { 'switch.unchanged': {}, 'switch.unknown': { '+': { s: 'on' } } },
      r: ['switch.removed'],
      a: { 'switch.new': { s: 'on', a: {} as unknown as HassState['attributes'], c: 'ctx20', lc: 1700000300 } },
    });
    await wait(100);
    expect(events).toHaveLength(3);
    expect(events[2][1]).toBe('switch.unchanged');
    expect(events[2][3]).toEqual(events[2][2]);
    expect(homeAssistant.hassStates.get('switch.new')?.state).toBe('on');
    expect(homeAssistant.hassStates.has('switch.unknown')).toBe(false);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Entity id ${CYAN}switch.unknown${db} has no previous state processing entities event`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Entity id ${CYAN}switch.removed${db} removed from Home Assistant`);

    // Events of other subscriptions are still processed as before
    sendEvent(id + 1000, { event_type: 'unknown_event' } as unknown as HassCompressedStatesEvent);
    await wait(100);
    expect(events).toHaveLength(3);
    homeAssistant.removeAllListeners('event');
  });

  it('should replace the previous subscription', async () => {
    const previousId = Number(homeAssistant.entitiesSubscriptionId);
    const id = await homeAssistant.subscribeEntities(['switch.kitchen']);
    await wait(100);
    expect(id).not.toBe(previousId);
    expect(homeAssistant.entitiesSubscriptionId).toBe(id);
    expect(unsubscribed).toContain(previousId);

    // The unsubscribe error of the previous subscription is only logged
    failUnsubscribe = true;
    const newId = await homeAssistant.subscribeEntities(['switch.kitchen']);
    await wait(100);
    expect(homeAssistant.entitiesSubscriptionId).toBe(newId);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Error unsubscribing from entities subscription ${CYAN}${id}${db}: Subscription not found`);
    failUnsubscribe = false;
  });

  it('should keep the previous subscription when the request fails', async () => {
    const previousId = homeAssistant.entitiesSubscriptionId;
    await expect(homeAssistant.subscribeEntities(['error'])).rejects.toThrow('Not a valid entity id');
    expect(homeAssistant.entitiesSubscriptionId).toBe(previousId);

    await expect(homeAssistant.subscribeEntities(['notajson'])).rejects.toThrow();
    expect(homeAssistant.entitiesSubscriptionId).toBe(previousId);

    homeAssistant.responseTimeout = 1;
    await expect(homeAssistant.subscribeEntities(['noresponse'])).rejects.toThrow(
      `Subscribe entities id ${(homeAssistant as any).requestId - 1} did not complete before the timeout`,
    );
    homeAssistant.responseTimeout = 10000;
    expect(homeAssistant.entitiesSubscriptionId).toBe(previousId);
  });

  it('should not restore the previous subscription when a newer request replaced it', async () => {
    homeAssistant.responseTimeout = 300;
    const pending = homeAssistant.subscribeEntities(['noresponse']).catch((error: unknown) => error);
    const id = await homeAssistant.subscribeEntities(['light.living']);
    expect(String(await pending)).toContain('did not complete before the timeout');
    homeAssistant.responseTimeout = 10000;
    expect(homeAssistant.entitiesSubscriptionId).toBe(id);
  });

  it('should reset the subscription when closed', async () => {
    expect(homeAssistant.entitiesSubscriptionId).not.toBeNull();
    await homeAssistant.close();
    homeAssistant.removeAllListeners();
    expect(homeAssistant.entitiesSubscriptionId).toBeNull();
  });

  it('should reject when the WebSocket is not open', async () => {
    homeAssistant.connected = true;
    await expect(homeAssistant.subscribeEntities(['light.living'])).rejects.toThrow('Subscribe entities error: WebSocket not open');
    homeAssistant.connected = false;
  });
});
