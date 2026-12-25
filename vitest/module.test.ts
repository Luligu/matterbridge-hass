/**
 * @file vitest/module.test.ts
 * @description This file contains the tests for the class HomeAssistantPlatform.
 * @author Luca Liguori
 */

/* oxlint-disable eslint/no-console */
/* oxlint-disable eslint/no-use-before-define */

/**
 * WARNING!!!
 * The tests in this unit are supposed to run sequentially because they depend on the Matterbridge/Matter state.
 * Is not possible for timing reasons to create and destroy a Matter node each test to keep isolation.
 */

const NAME = 'Platform';
const MATTER_PORT = 6000;

import fs from 'node:fs';
import path from 'node:path';

import { bridgedNode, colorTemperatureLight, dimmablePlugInUnit, MatterbridgeEndpoint, onOffPlugInUnit, windowCovering } from 'matterbridge';
import { CYAN, db, dn, er, idn, ign, LogLevel, nf, or, rs, wr } from 'matterbridge/logger';
import {
  BooleanState,
  BridgedDeviceBasicInformation,
  FanControl,
  IlluminanceMeasurement,
  OccupancySensing,
  OnOff,
  PowerSource,
  WindowCovering,
} from 'matterbridge/matter/clusters';
import { EndpointNumber } from 'matterbridge/matter/types';
import { flushAsync } from 'matterbridge/test-utils';
import {
  HOMEDIR,
  createServerNode,
  createTestEnvironment,
  destroyTestEnvironment,
  flushServerNode,
  log,
  loggerDebugSpy,
  loggerErrorSpy,
  loggerInfoSpy,
  loggerLogSpy,
  loggerNoticeSpy,
  loggerWarnSpy,
  setDebug,
  setupTest,
} from 'matterbridge/test-utils/vitest';
import { wait } from 'matterbridge/utils';

import type { HassArea, HassConfig, HassDevice, HassEntity, HassLabel, HassServices, HassState } from '../src/haTypes.js';
import { HomeAssistant } from '../src/homeAssistant.js';
import type { HomeAssistantPlatform as HomeAssistantPlatformType, HomeAssistantPlatformConfig } from '../src/module.js';
import { MutableDevice } from '../src/mutableDevice.js';

const setAttributeMatterbridgeEndpointSpy = vi.spyOn(MatterbridgeEndpoint.prototype, 'setAttribute');
const triggerSwitchEventMatterbridgeEndpointSpy = vi.spyOn(MatterbridgeEndpoint.prototype, 'triggerSwitchEvent');

const readMockHomeAssistantFile = (): {
  devices: HassDevice[];
  entities: HassEntity[];
  areas: HassArea[];
  labels: HassLabel[];
  states: HassState[];
  config: HassConfig;
  services: HassServices;
} | null => {
  const filePath = path.join('mock', 'homeassistant.json');
  try {
    const data = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(data) as {
      devices: HassDevice[];
      entities: HassEntity[];
      areas: HassArea[];
      labels: HassLabel[];
      states: HassState[];
      config: HassConfig;
      services: HassServices;
    };
  } catch (error) {
    console.error('Error reading or parsing homeassistant.json:', error);
    return null;
  }
};

const { savePayloadMock, writeReportMock } = vi.hoisted(() => ({
  savePayloadMock: vi.fn(async () => {}),
  writeReportMock: vi.fn(async () => ''),
}));

vi.mock('../src/payload.js', () => ({
  savePayload: savePayloadMock,
}));

vi.mock('../src/report.js', () => ({
  writeReport: writeReportMock,
}));

const { default: initializePlugin, HomeAssistantPlatform } = await import('../src/module.js');

// Setup the test environment
await setupTest(NAME, false);

/**
 * Executes the `on` command handler with a faked `setTimeout`, so the 500 ms revert of momentary entities runs inside the test.
 *
 * @param {MatterbridgeEndpoint} device - The endpoint to send the command to.
 * @param {boolean} reverts - Whether the entity reverts to off after the command.
 */
async function executeOnCommand(device: MatterbridgeEndpoint, reverts: boolean): Promise<void> {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  try {
    await device.executeCommandHandler('on', {}, 'onOff', {} as any, device);
    expect(vi.getTimerCount()).toBe(reverts ? 1 : 0);
    setAttributeMatterbridgeEndpointSpy.mockClear();
    vi.runOnlyPendingTimers();
  } finally {
    vi.useRealTimers();
  }
  expect(setAttributeMatterbridgeEndpointSpy.mock.calls.map(([, attribute, value]) => [attribute, value])).toEqual(reverts ? [['onOff', false]] : []);
}

describe('HassPlatform', () => {
  let haPlatform: HomeAssistantPlatformType;

  const mockConfig: HomeAssistantPlatformConfig = JSON.parse(fs.readFileSync(path.join('.', 'matterbridge-hass.config.json'), 'utf-8'));
  mockConfig.token = 'long-lived token'; // Replace with a valid long-lived token for actual testing

  const mockData = readMockHomeAssistantFile();
  if (!mockData) {
    throw new Error('Failed to read or parse mock homeassistant.json file');
  }

  const matterbridge = {
    matterbridgeDirectory: HOMEDIR + '/.matterbridge',
    matterbridgePluginDirectory: HOMEDIR + '/Matterbridge',
    systemInformation: {
      ipv4Address: undefined,
      ipv6Address: undefined,
      osRelease: 'xx.xx.xx.xx.xx.xx',
      nodeVersion: '22.1.10',
    },
    matterbridgeVersion: '3.11.7',
    log,
    addBridgedEndpoint: vi.fn(async (pluginName: string, device: MatterbridgeEndpoint) => {
      console.log(`Mocked Matterbridge.addBridgedEndpoint: ${pluginName} ${device.name}`);
      return Promise.resolve();
    }),
    removeBridgedEndpoint: vi.fn(async (pluginName: string, device: MatterbridgeEndpoint) => {
      console.log(`Mocked Matterbridge.removeBridgedEndpoint: ${pluginName} ${device.name}`);
      return Promise.resolve();
    }),
    removeAllBridgedEndpoints: vi.fn(async (pluginName: string) => {
      console.log(`Mocked Matterbridge.removeAllBridgedEndpoints: ${pluginName}`);
      return Promise.resolve();
    }),
    addVirtualEndpoint: vi.fn(async (pluginName: string, name: string, type: 'light' | 'outlet' | 'switch' | 'mounted_switch', callback: () => Promise<void>) => {
      console.log(`Mocked Matterbridge.addVirtualEndpoint`);
      return true;
    }),
  } as any;

  const connectSpy = vi.spyOn(HomeAssistant.prototype, 'connect').mockImplementation(async () => {
    console.log(`Mocked HomeAssistant.connect`);
    return Promise.resolve('2024.09.1');
  });
  const closeSpy = vi.spyOn(HomeAssistant.prototype, 'close').mockImplementation(async () => {
    console.log(`Mocked HomeAssistant.close`);
    return Promise.resolve();
  });
  const subscribeSpy = vi.spyOn(HomeAssistant.prototype, 'subscribe').mockImplementation(async (event?: string) => {
    console.log(`Mocked HomeAssistant.subscribe: ${event}`);
    return Promise.resolve(15);
  });
  const fetchDataSpy = vi.spyOn(HomeAssistant.prototype, 'fetchData').mockImplementation(async () => {
    console.log(`Mocked HomeAssistant.fetchData`);
    return Promise.resolve();
  });
  const fetchSpy = vi.spyOn(HomeAssistant.prototype, 'fetch').mockImplementation(async (type: string, timeout = 5000) => {
    console.log(`Mocked HomeAssistant.fetch: ${type}`);
    if (type === 'config/device_registry/list') {
      return Promise.resolve(mockData.devices);
    } else if (type === 'config/entity_registry/list') {
      return Promise.resolve(mockData.entities);
    } else if (type === 'get_states') {
      return Promise.resolve(mockData.states);
    }
    return Promise.resolve(mockData.config);
  });
  const callServiceSpy = vi
    .spyOn(HomeAssistant.prototype, 'callService')
    .mockImplementation(async (domain: string, service: string, entityId: string, serviceData: Record<string, any> = {}, id?: number) => {
      console.log(`Mocked HomeAssistant.callService: domain ${domain} service ${service} entityId ${entityId}`);
      return Promise.resolve({} as any);
    });

  beforeAll(async () => {
    // Create the test environment
    await createTestEnvironment();
    // Create the server node and aggregator
    await createServerNode(MATTER_PORT);
  });

  beforeEach(() => {
    // Clear all mocks
    vi.clearAllMocks();

    // Reset HomeAssistantPlatform instance
    if (haPlatform) {
      haPlatform.haSubscriptionId = 1;
      haPlatform.ha.connected = true;
      haPlatform.ha.hassConfig = {} as HassConfig;
      haPlatform.ha.hassServices = {};
      haPlatform.ha.dataFetched = true;
      haPlatform.ha.hassDevices.clear();
      haPlatform.ha.hassEntities.clear();
      haPlatform.ha.hassStates.clear();
      // haPlatform.ha.hassAreas.clear();
      // haPlatform.ha.hassLabels.clear();
      haPlatform.matterbridgeDevices.clear();
      haPlatform.endpointNames.clear();
      haPlatform.batteryVoltageEntities.clear();
      haPlatform.updatingEntities.clear();
      haPlatform.offUpdatedEntities.clear();
    }
  });

  afterEach(async () => {
    await setDebug(false);
  });

  afterAll(async () => {
    // Flush the server node (create-only mode)
    await flushServerNode();
    // Destroy the test environment
    await destroyTestEnvironment();

    // Restore all mocks
    vi.restoreAllMocks();

    // logKeepAlives(log);
  });

  it('should return an instance of HomeAssistantPlatform', async () => {
    haPlatform = initializePlugin(matterbridge, log, mockConfig);
    expect(haPlatform).toBeInstanceOf(HomeAssistantPlatform);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Initializing platform ${mockConfig.name}...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Platform ${mockConfig.name} initialized successfully`);
  });

  it('should shutdown the platform', async () => {
    expect(haPlatform).toBeInstanceOf(HomeAssistantPlatform);
    await haPlatform.onShutdown('Unit test shutdown');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shutting down platform ${mockConfig.name} with reason: Unit test shutdown...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Platform ${mockConfig.name} shut down successfully`);
  });

  it.each([
    { host: '', token: '' },
    { host: 'http://homeassistant.local:8123', token: '' },
    { host: '', token: 'long-lived token' },
  ])('should return without starting or configuring when credentials are missing: %j', async (credentials) => {
    const snackbarSpy = vi.spyOn(HomeAssistantPlatform.prototype, 'wssSendSnackbarMessage').mockImplementation(() => {});
    const platform = new HomeAssistantPlatform(matterbridge, log, { ...mockConfig, ...credentials });
    expect(platform.onboarding).toBe(true);
    expect(platform.ha).toBeInstanceOf(HomeAssistant);
    expect(loggerErrorSpy).toHaveBeenCalledWith('Host and token must be defined in the configuration');
    expect(snackbarSpy).toHaveBeenCalledWith('Home Assistant Plugin: configure Host and Token', 0, 'error');

    for (const lifecycle of ['onStart', 'onConfigure'] as const) {
      loggerErrorSpy.mockClear();
      snackbarSpy.mockClear();
      await expect(platform[lifecycle]()).resolves.toBeUndefined();
      expect(loggerErrorSpy).toHaveBeenCalledWith('Host and token must be defined in the configuration');
      expect(snackbarSpy).toHaveBeenCalledWith('Home Assistant Plugin: configure Host and Token', 0, 'error');
    }
    await expect(platform.onChangeLoggerLevel(LogLevel.DEBUG)).resolves.toBeUndefined();
    expect(platform.log.logLevel).toBe(LogLevel.DEBUG);
    expect(platform.ha.log.logLevel).toBe(LogLevel.DEBUG);
    snackbarSpy.mockRestore();
  });

  it('should set the default values for a config missing the new properties', async () => {
    const snackbarSpy = vi.spyOn(HomeAssistantPlatform.prototype, 'wssSendSnackbarMessage').mockImplementation(() => {});
    const platform = new HomeAssistantPlatform(matterbridge, log, { name: 'matterbridge-hass', type: 'DynamicPlatform', version: '1.0.0' } as HomeAssistantPlatformConfig);
    expect(platform.onboarding).toBe(true);
    expect(platform.config).toEqual({
      name: 'matterbridge-hass',
      type: 'DynamicPlatform',
      version: '1.0.0',
      certificatePath: '',
      rejectUnauthorized: true,
      reconnectTimeout: 60,
      reconnectRetries: 10,
      filterByArea: '',
      filterByLabel: '',
      whiteList: [],
      blackList: [],
      entityWhiteList: [],
      entityBlackList: [],
      deviceEntityBlackList: {},
      splitByLabel: '',
      splitNameStrategy: 'Entity name',
      controllerStrategy: 'Merge',
      autoRoomPrefix: false,
      namePostfix: '',
      postfix: '',
      airQualityRegex: '',
      enableServerRvc: true,
      discardHiddenEntities: false,
      discardConfigCategory: false,
      discardDiagnosticCategory: false,
      virtualControlLabel: '',
      subscribeExportedEntitiesOnly: false,
      debug: false,
      unregisterOnShutdown: false,
    });
    snackbarSpy.mockRestore();
  });

  it('should keep the valid values of the config', async () => {
    const snackbarSpy = vi.spyOn(HomeAssistantPlatform.prototype, 'wssSendSnackbarMessage').mockImplementation(() => {});
    const config = {
      name: 'matterbridge-hass',
      type: 'DynamicPlatform',
      version: '1.0.0',
      host: '',
      token: '',
      certificatePath: '/path/to/cert.pem',
      rejectUnauthorized: false,
      reconnectTimeout: 120,
      reconnectRetries: 5,
      filterByArea: 'Living room',
      filterByLabel: 'Matter',
      whiteList: ['Device 1'],
      blackList: ['Device 2'],
      entityWhiteList: ['switch.switch_1'],
      entityBlackList: ['switch.switch_2'],
      deviceEntityBlackList: { 'Device 1': ['sensor.sensor_1'] },
      splitByLabel: 'Split',
      splitNameStrategy: 'Friendly name',
      controllerStrategy: 'Matter',
      autoRoomPrefix: true,
      namePostfix: 'AB',
      postfix: 'CD',
      airQualityRegex: '^sensor\\..*_air_quality$',
      enableServerRvc: false,
      discardHiddenEntities: true,
      discardConfigCategory: true,
      discardDiagnosticCategory: true,
      virtualControlLabel: 'Virtual',
      subscribeExportedEntitiesOnly: true,
      debug: true,
      unregisterOnShutdown: true,
    } as HomeAssistantPlatformConfig;
    const platform = new HomeAssistantPlatform(matterbridge, log, { ...config, splitEntities: ['switch.switch_3'] });
    expect(platform.onboarding).toBe(true);
    expect(platform.config).toEqual(config);
    snackbarSpy.mockRestore();
  });

  it('should initialize platform with config name', async () => {
    mockConfig.host = 'http://homeassistant.local:8123';
    mockConfig.token = 'long-lived token';
    haPlatform = new HomeAssistantPlatform(matterbridge, log, mockConfig);
    haPlatform.dryRun = true; // Set dryRun to true to skip validation
    // @ts-expect-error - setMatterNode is intentionally private
    haPlatform.setMatterNode?.(matterbridge.addBridgedEndpoint, matterbridge.removeBridgedEndpoint, matterbridge.removeAllBridgedEndpoints, matterbridge.addVirtualEndpoint);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`MatterbridgeDynamicPlatform loaded`);

    await new Promise<void>((resolve) => {
      haPlatform.ha.once('error', (error) => {
        if (error === 'Test error') resolve();
      });
      haPlatform.ha.emit('error', 'Test error');
    });
  });

  it('should not initialize platform with wrong version', () => {
    expect(() => new HomeAssistantPlatform({ ...matterbridge, matterbridgeVersion: '3.8.0' }, log, mockConfig)).toThrow('This plugin requires Matterbridge version >= "3.11.7".');
  });

  it('should validate with white and black list', () => {
    haPlatform.config.whiteList = ['white1', 'white2', 'white3'];
    haPlatform.config.blackList = ['black1', 'black2', 'black3'];
    expect(haPlatform.validateDevice('white1')).toBe(true);
    expect(haPlatform.validateDevice('black2')).toBe(false);
    expect(haPlatform.validateDevice(['white1', 'black2'])).toBe(false);
    expect(haPlatform.validateDevice('xDevice')).toBe(false);
    expect(haPlatform.validateDevice('')).toBe(false);
  });

  it('should validate with white list', () => {
    haPlatform.config.whiteList = ['white1', 'white2', 'white3'];
    haPlatform.config.blackList = [];
    expect(haPlatform.validateDevice('white1')).toBe(true);
    expect(haPlatform.validateDevice('black2')).toBe(false);
    expect(haPlatform.validateDevice(['white1', 'black2'])).toBe(true);
    expect(haPlatform.validateDevice('xDevice')).toBe(false);
    expect(haPlatform.validateDevice('')).toBe(false);
  });

  it('should validate with black list', () => {
    haPlatform.config.whiteList = [];
    haPlatform.config.blackList = ['black1', 'black2', 'black3'];
    expect(haPlatform.validateDevice('whiteDevice')).toBe(true);
    expect(haPlatform.validateDevice('black1')).toBe(false);
    expect(haPlatform.validateDevice('black2')).toBe(false);
    expect(haPlatform.validateDevice('black3')).toBe(false);
    expect(haPlatform.validateDevice(['x', 'y', 'z'])).toBe(true);
    expect(haPlatform.validateDevice(['x', 'y', 'z', 'black3'])).toBe(false);
    expect(haPlatform.validateDevice('xDevice')).toBe(true);
    expect(haPlatform.validateDevice('')).toBe(true);
  });

  it('should validate with no white and black list', () => {
    haPlatform.config.whiteList = [];
    haPlatform.config.blackList = [];
    expect(haPlatform.validateDevice('whiteDevice')).toBe(true);
    expect(haPlatform.validateDevice(['whiteDevice', '123456'])).toBe(true);
    expect(haPlatform.validateDevice('blackDevice')).toBe(true);
    expect(haPlatform.validateDevice(['blackDevice', '123456'])).toBe(true);
    expect(haPlatform.validateDevice('')).toBe(true);
  });

  it('should validate with entity white and black list', () => {
    haPlatform.config.entityWhiteList = ['white'];
    haPlatform.config.entityBlackList = ['black'];
    haPlatform.config.deviceEntityBlackList = {};
    expect(haPlatform.validateEntity('any', 'white.white_entity')).toBe(true);
    expect(haPlatform.validateEntity('any', 'black.black_entity')).toBe(false);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Skipping entity ${CYAN}black.black_entity${nf} because in entityBlackList`);
    expect(haPlatform.validateEntity('any', 'green.black_entity')).toBe(false);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Skipping entity ${CYAN}green.black_entity${nf} because not in entityWhiteList`);

    vi.clearAllMocks();
    expect(haPlatform.validateEntity('any', 'black.black_entity', false)).toBe(false);
    expect(haPlatform.validateEntity('any', 'green.black_entity', false)).toBe(false);
    expect(loggerLogSpy).not.toHaveBeenCalled();

    haPlatform.config.entityWhiteList = [];
    haPlatform.config.entityBlackList = [];
    haPlatform.config.deviceEntityBlackList = {};
  });

  it('should validate with device entity black list and entity black list', () => {
    haPlatform.config.entityWhiteList = [];
    haPlatform.config.entityBlackList = ['black'];
    haPlatform.config.deviceEntityBlackList = {
      device1: ['green.black_entity_device1'],
    };
    expect(haPlatform.validateEntity('any', 'white.white_entity')).toBe(true);
    expect(haPlatform.validateEntity('any', 'black.black_entity')).toBe(false);
    expect(haPlatform.validateEntity('any', 'green.green_entity_device1')).toBe(true);

    expect(haPlatform.validateEntity('device1', 'white.white_entity')).toBe(true);
    expect(haPlatform.validateEntity('device1', 'black.black_entity')).toBe(false);
    expect(haPlatform.validateEntity('device1', 'green.black_entity_device1')).toBe(false);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Skipping entity ${CYAN}green.black_entity_device1${nf} for device ${CYAN}device1${nf} because in deviceEntityBlackList`,
    );

    vi.clearAllMocks();
    expect(haPlatform.validateEntity('device1', 'green.black_entity_device1', false)).toBe(false);
    expect(loggerLogSpy).not.toHaveBeenCalled();

    haPlatform.config.entityWhiteList = [];
    haPlatform.config.entityBlackList = [];
    haPlatform.config.deviceEntityBlackList = {};
  });

  it('should set areas', () => {
    haPlatform.ha.hassAreas.clear();
    haPlatform.ha.hassAreas.set('area1', {
      area_id: 'area1',
      name: 'Living Room',
    } as HassArea);
    haPlatform.ha.hassAreas.set('area2', {
      area_id: 'area2',
      name: 'Kitchen',
    } as HassArea);
    expect(haPlatform.ha.hassAreas.size).toBe(2);
    expect(haPlatform.ha.hassAreas.get('area1')).toEqual({
      area_id: 'area1',
      name: 'Living Room',
    });
    expect(haPlatform.ha.hassAreas.get('area2')).toEqual({
      area_id: 'area2',
      name: 'Kitchen',
    });
  });

  it('should set labels', () => {
    haPlatform.ha.hassLabels.clear();
    haPlatform.ha.hassLabels.set('label1', {
      label_id: 'label1',
      name: 'Label 1',
      description: 'This is label 1',
    } as HassLabel);
    haPlatform.ha.hassLabels.set('label2', {
      label_id: 'label2',
      name: 'Label 2',
      description: 'This is label 2',
    } as HassLabel);
    expect(haPlatform.ha.hassLabels.size).toBe(2);
    expect(haPlatform.ha.hassLabels.get('label1')).toEqual({
      label_id: 'label1',
      name: 'Label 1',
      description: 'This is label 1',
    });
    expect(haPlatform.ha.hassLabels.get('label2')).toEqual({
      label_id: 'label2',
      name: 'Label 2',
      description: 'This is label 2',
    });
  });

  it('should clear areas, labels and reset filters', () => {
    haPlatform.ha.hassAreas.clear();
    expect(haPlatform.ha.hassAreas.size).toBe(0);
    haPlatform.ha.hassLabels.clear();
    expect(haPlatform.ha.hassLabels.size).toBe(0);
    mockConfig.filterByArea = '';
    mockConfig.filterByLabel = '';
  });

  it('should call commandHandler', async () => {
    expect(haPlatform).toBeDefined();
    const device = new MatterbridgeEndpoint(bridgedNode, { id: 'dimmableDoubleOutlet' }, true);
    expect(device).toBeDefined();
    if (!device) return;

    const child1 = device.addChildDeviceTypeWithClusterServer('switch.switch_switch_1', [dimmablePlugInUnit], [], { number: EndpointNumber(1) });
    expect(child1).toBeDefined();
    child1.number = EndpointNumber(1);

    const child2 = device.addChildDeviceTypeWithClusterServer('switch.switch_switch_2', [dimmablePlugInUnit], [], { number: EndpointNumber(2) });
    expect(child2).toBeDefined();
    child2.number = EndpointNumber(2);

    const child3 = device.addChildDeviceTypeWithClusterServer('light.light_light_3', [colorTemperatureLight], [], { number: EndpointNumber(3) });
    expect(child3).toBeDefined();
    child3.number = EndpointNumber(3);

    const child4 = device.addChildDeviceTypeWithClusterServer('cover.cover_cover_4', [windowCovering], [], { number: EndpointNumber(4) });
    expect(child4).toBeDefined();
    child4.number = EndpointNumber(4);

    vi.clearAllMocks();
    await haPlatform.commandHandler({ endpoint: child1, request: {}, cluster: 'onOff', attributes: {} }, 'switch.switch_switch_1', 'on');
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Received matter command ${ign}on${rs}${db} for endpoint ${or}switch.switch_switch_1${db}:${or}${child1.number}${db}`),
    );
    expect(callServiceSpy).toHaveBeenCalledWith('switch', 'turn_on', 'switch.switch_switch_1', undefined);

    vi.clearAllMocks();
    await haPlatform.commandHandler({ endpoint: child2, request: {}, cluster: 'onOff', attributes: {} }, 'switch.switch_switch_2', 'off');
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Received matter command ${ign}off${rs}${db} for endpoint ${or}switch.switch_switch_2${db}:${or}${child2.number}${db}`),
    );
    expect(callServiceSpy).toHaveBeenCalledWith('switch', 'turn_off', 'switch.switch_switch_2', undefined);

    vi.clearAllMocks();
    await haPlatform.commandHandler({ endpoint: child3, request: { level: 100 }, cluster: 'levelControl', attributes: {} }, 'light.light_light_3', 'moveToLevel');
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Received matter command ${ign}moveToLevel${rs}${db} for endpoint ${or}light.light_light_3${db}:${or}${child3.number}${db}`),
    );
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining(`Command ${ign}moveToLevel${rs}${wr} not supported`));
    expect(callServiceSpy).toHaveBeenCalledWith('light', 'turn_on', 'light.light_light_3', expect.objectContaining({ brightness: 100 }));

    vi.clearAllMocks();
    await haPlatform.commandHandler({ endpoint: child3, request: { level: 100 }, cluster: 'levelControl', attributes: {} }, 'light.light_light_3', 'moveToLevelWithOnOff');
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Received matter command ${ign}moveToLevelWithOnOff${rs}${db} for endpoint ${or}light.light_light_3${db}:${or}${child3.number}${db}`),
    );
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining(`Command ${ign}moveToLevelWithOnOff${rs}${wr} not supported`));
    expect(callServiceSpy).toHaveBeenCalledWith('light', 'turn_on', 'light.light_light_3', expect.objectContaining({ brightness: 100 }));

    // Light off and minLevel undefined => fallback to minLevel 1
    vi.clearAllMocks();
    const getAttribute = child3.getAttribute.bind(child3);
    const getAttributeSpy = vi
      .spyOn(child3, 'getAttribute')
      .mockImplementation(((cluster: any, attribute: string, log?: any) =>
        attribute === 'onOff' ? false : attribute === 'minLevel' ? undefined : getAttribute(cluster, attribute, log)) as any);
    await haPlatform.commandHandler({ endpoint: child3, request: { level: 100 }, cluster: 'levelControl', attributes: {} }, 'light.light_light_3', 'moveToLevelWithOnOff');
    expect(callServiceSpy).toHaveBeenCalledWith('light', 'turn_on', 'light.light_light_3', expect.objectContaining({ brightness: 100 }));
    getAttributeSpy.mockRestore();

    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: child3, request: { colorTemperatureMireds: 300 }, cluster: 'colorControl', attributes: {} },
      'light.light_light_3',
      'moveToColorTemperature',
    );
    expect(callServiceSpy).toHaveBeenCalledWith('light', 'turn_on', 'light.light_light_3', expect.objectContaining({ color_temp_kelvin: 3333 }));

    vi.clearAllMocks();
    await haPlatform.commandHandler({ endpoint: child3, request: { colorX: 32000, colorY: 32000 }, cluster: 'colorControl', attributes: {} }, 'light.light_light_3', 'moveToColor');
    expect(callServiceSpy).toHaveBeenCalledWith('light', 'turn_on', 'light.light_light_3', expect.objectContaining({ xy_color: [0.4883, 0.4883] }));

    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: child3, request: { hue: 50 }, cluster: 'colorControl', attributes: { currentSaturation: { value: 50 } } },
      'light.light_light_3',
      'moveToHue',
    );
    expect(callServiceSpy).toHaveBeenCalledWith('light', 'turn_on', 'light.light_light_3', expect.objectContaining({ hs_color: [71, 20] }));

    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: child3, request: { saturation: 50 }, cluster: 'colorControl', attributes: { currentHue: { value: 50 } } },
      'light.light_light_3',
      'moveToSaturation',
    );
    expect(callServiceSpy).toHaveBeenCalledWith('light', 'turn_on', 'light.light_light_3', expect.objectContaining({ hs_color: [71, 20] }));

    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: child3, request: { hue: 50, saturation: 50 }, cluster: 'colorControl', attributes: {} },
      'light.light_light_3',
      'moveToHueAndSaturation',
    );
    expect(callServiceSpy).toHaveBeenCalledWith('light', 'turn_on', 'light.light_light_3', expect.objectContaining({ hs_color: [71, 20] }));

    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: child4, request: { liftPercent100thsValue: 0 }, cluster: 'windowCovering', attributes: {} },
      'cover.cover_cover_4',
      'goToLiftPercentage',
    );
    expect(callServiceSpy).toHaveBeenCalledWith('cover', 'open_cover', 'cover.cover_cover_4');

    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: child4, request: { liftPercent100thsValue: 10000 }, cluster: 'windowCovering', attributes: {} },
      'cover.cover_cover_4',
      'goToLiftPercentage',
    );
    expect(callServiceSpy).toHaveBeenCalledWith('cover', 'close_cover', 'cover.cover_cover_4');

    callServiceSpy.mockClear();
    await haPlatform.commandHandler({ endpoint: child2, request: {}, cluster: 'onOff', attributes: {} }, 'switch.switch_switch_2', 'unknown');
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Received matter command ${ign}unknown${rs}${db} for endpoint ${or}switch.switch_switch_2${db}:${or}${child2.number}${db}`),
    );
    expect(callServiceSpy).not.toHaveBeenCalled();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining(`Command ${ign}unknown${rs}${wr} not supported`));
  });

  it('should call subscribeHandler', async () => {
    expect(haPlatform).toBeDefined();
    const device = new MatterbridgeEndpoint(bridgedNode, { id: 'test' }, true);
    expect(device).toBeDefined();
    if (!device) return;
    expect(haPlatform.matterbridgeDevices.size).toBe(0);
    haPlatform.matterbridgeDevices.set('123456789', device);

    haPlatform.subscribeHandler({ device_id: '123', entity_id: undefined } as any, {} as any, undefined, undefined, {} as any);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Subscribe handler: Matterbridge device 123 for undefined not found: skipping it`);

    haPlatform.subscribeHandler({ device_id: '123456789', entity_id: 'notvalid' } as any, {} as any, undefined, undefined, {} as any);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Subscribe handler: Endpoint notvalid for device 123456789 not found: skipping it`);

    haPlatform.subscribeHandler({ entity_id: 'notvalid' } as any, {} as any, undefined, undefined, {} as any);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Subscribe handler: Endpoint notvalid for device 123456789 not found: skipping it`);

    // Split entities are registered by entity_id, not device_id; subscribeHandler must fall back to the entity_id lookup (see PR #239).
    haPlatform.matterbridgeDevices.set('switch.split_switch', device);
    haPlatform.subscribeHandler({ device_id: 'no-such-device', entity_id: 'switch.split_switch' } as any, {} as any, undefined, undefined, {} as any);
    expect(loggerDebugSpy).not.toHaveBeenCalledWith(`Subscribe handler: Matterbridge device no-such-device for switch.split_switch not found: skipping it`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Subscribe handler: Endpoint switch.split_switch for device no-such-device not found: skipping it`);

    haPlatform.matterbridgeDevices.clear();
  });

  it('should call updateHandler', async () => {
    expect(haPlatform).toBeDefined();
    const device = new MatterbridgeEndpoint(bridgedNode, { id: 'dimmableDoubleOutlet' }, true);
    expect(device).toBeDefined();
    if (!device) return;

    const child1 = device.addChildDeviceTypeWithClusterServer('switch.switch_switch_1', [dimmablePlugInUnit], [], { number: EndpointNumber(1) });
    expect(child1).toBeDefined();
    child1.number = EndpointNumber(1);

    const child2 = device.addChildDeviceTypeWithClusterServer('switch.switch_switch_2', [dimmablePlugInUnit], [], { number: EndpointNumber(2) });
    expect(child2).toBeDefined();
    child2.number = EndpointNumber(2);

    const child3 = device.addChildDeviceTypeWithClusterServer('light.light_light_3', [colorTemperatureLight], [], { number: EndpointNumber(3) });
    expect(child3).toBeDefined();
    child3.number = EndpointNumber(3);

    expect(haPlatform.matterbridgeDevices.size).toBe(0);
    haPlatform.matterbridgeDevices.set('dimmableDoubleOutlet', device);

    vi.clearAllMocks();
    haPlatform.endpointNames.set('notanentity', 'notanentity');
    await haPlatform.updateHandler('notadevice', 'notanentity', { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Update handler: Matterbridge device notadevice for notanentity not found: skipping it`);
    haPlatform.endpointNames.delete('notanentity');

    vi.clearAllMocks();
    await haPlatform.updateHandler('dimmableDoubleOutlet', 'notanentity', { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Update handler: Endpoint notanentity for dimmableDoubleOutlet not found: skipping it`);

    vi.clearAllMocks();
    await haPlatform.updateHandler('dimmableDoubleOutlet', 'switch.switch_switch_1', { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Received update event from Home Assistant device ${idn}${device?.deviceName}${rs}${db} entity ${CYAN}switch.switch_switch_1${db}`),
    );

    haPlatform.matterbridgeDevices.delete('dimmableDoubleOutlet');
    expect(haPlatform.matterbridgeDevices.size).toBe(0);
  });

  it('should skip missing devices and log only mapped entities using the entity ID when the device ID is null', async () => {
    const state = { entity_id: 'switch.missing', state: 'off', attributes: {} } as HassState;

    await haPlatform.updateHandler(null, state.entity_id, state, state);
    expect(loggerDebugSpy).not.toHaveBeenCalled();

    haPlatform.endpointNames.set(state.entity_id, '');
    await haPlatform.updateHandler(null, state.entity_id, state, state);
    expect(loggerDebugSpy).toHaveBeenCalledExactlyOnceWith('Update handler: Matterbridge device switch.missing for switch.missing not found: skipping it');
    expect(setAttributeMatterbridgeEndpointSpy).not.toHaveBeenCalled();
  });

  it('should update the mapped child when the mapped endpoint name contains dots', async () => {
    const device = new MatterbridgeEndpoint(bridgedNode, { id: 'mappedOutlet' }, true);
    const child = device.addChildDeviceTypeWithClusterServer('switch.plug', [onOffPlugInUnit], [], { number: EndpointNumber(1) });
    child.number = EndpointNumber(1);
    haPlatform.matterbridgeDevices.set('mappedOutlet', device);
    haPlatform.endpointNames.set('switch.alias', 'switch.plug');
    const oldState = { entity_id: 'switch.alias', state: 'off', attributes: {} } as HassState;

    expect(child.id).toBe('switchplug');

    await haPlatform.updateHandler('mappedOutlet', 'switch.alias', oldState, { ...oldState, state: 'on' });

    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledExactlyOnceWith(OnOff.id, 'onOff', true, device.log);
    expect(setAttributeMatterbridgeEndpointSpy.mock.contexts[0]).toBe(child);
  });

  it('should derive the cover position from the state when the cover has no position attribute', async () => {
    const device = new MatterbridgeEndpoint(bridgedNode, { id: 'garageDoor' }, true);
    const child = device.addChildDeviceType('cover.garage_door', [windowCovering], { number: EndpointNumber(1) }).createDefaultWindowCoveringClusterServer();
    haPlatform.matterbridgeDevices.set('garageDoor', device);
    const openState = {
      entity_id: 'cover.garage_door',
      state: 'open',
      attributes: { device_class: 'garage', supported_features: 3, friendly_name: 'Garage Door' },
    } as unknown as HassState;
    const closedState = { ...openState, state: 'closed' };

    // Closed without current_position => fully closed
    vi.clearAllMocks();
    await haPlatform.updateHandler('garageDoor', 'cover.garage_door', openState, closedState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering, 'currentPositionLiftPercent100ths', 10000, child.log);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering, 'targetPositionLiftPercent100ths', 10000, child.log);

    // Open without current_position => fully open
    vi.clearAllMocks();
    await haPlatform.updateHandler('garageDoor', 'cover.garage_door', closedState, openState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering, 'currentPositionLiftPercent100ths', 0, child.log);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering, 'targetPositionLiftPercent100ths', 0, child.log);

    // Moving states don't derive any position
    vi.clearAllMocks();
    await haPlatform.updateHandler('garageDoor', 'cover.garage_door', openState, { ...openState, state: 'closing' });
    expect(setAttributeMatterbridgeEndpointSpy).not.toHaveBeenCalledWith(expect.anything(), 'currentPositionLiftPercent100ths', expect.anything(), expect.anything());

    // Position aware covers keep the reported position
    vi.clearAllMocks();
    await haPlatform.updateHandler('garageDoor', 'cover.garage_door', openState, {
      ...openState,
      attributes: { ...openState.attributes, supported_features: 15, current_position: 40 },
    } as unknown as HassState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering.id, 'currentPositionLiftPercent100ths', 6000, child.log);
    expect(setAttributeMatterbridgeEndpointSpy).not.toHaveBeenCalledWith(WindowCovering, 'currentPositionLiftPercent100ths', 0, child.log);

    haPlatform.matterbridgeDevices.delete('garageDoor');
  });

  it('should control and update the tilt when the cover supports tilt', async () => {
    const device = new MatterbridgeEndpoint(bridgedNode, { id: 'tiltCovers' }, true);
    const tiltOnly = device.addChildDeviceType('cover.tilt_only', [windowCovering], { number: EndpointNumber(1) }).createDefaultTiltWindowCoveringClusterServer();
    const liftTilt = device.addChildDeviceType('cover.venetian', [windowCovering], { number: EndpointNumber(2) }).createDefaultLiftTiltWindowCoveringClusterServer();
    haPlatform.matterbridgeDevices.set('tiltCovers', device);

    // Tilt only cover: open, close and stop use the tilt services
    vi.clearAllMocks();
    await haPlatform.commandHandler({ endpoint: tiltOnly, request: {}, cluster: 'windowCovering', attributes: {} }, 'cover.tilt_only', 'upOrOpen');
    expect(callServiceSpy).toHaveBeenCalledExactlyOnceWith('cover', 'open_cover_tilt', 'cover.tilt_only');
    vi.clearAllMocks();
    await haPlatform.commandHandler({ endpoint: tiltOnly, request: {}, cluster: 'windowCovering', attributes: {} }, 'cover.tilt_only', 'downOrClose');
    expect(callServiceSpy).toHaveBeenCalledExactlyOnceWith('cover', 'close_cover_tilt', 'cover.tilt_only');
    vi.clearAllMocks();
    await haPlatform.commandHandler({ endpoint: tiltOnly, request: {}, cluster: 'windowCovering', attributes: {} }, 'cover.tilt_only', 'stopMotion');
    expect(callServiceSpy).toHaveBeenCalledExactlyOnceWith('cover', 'stop_cover_tilt', 'cover.tilt_only');

    // goToTiltPercentage: 0 opens, 10000 closes, the other values set the tilt position
    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: tiltOnly, request: { tiltPercent100thsValue: 0 }, cluster: 'windowCovering', attributes: {} },
      'cover.tilt_only',
      'goToTiltPercentage',
    );
    expect(callServiceSpy).toHaveBeenCalledExactlyOnceWith('cover', 'open_cover_tilt', 'cover.tilt_only');
    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: tiltOnly, request: { tiltPercent100thsValue: 10000 }, cluster: 'windowCovering', attributes: {} },
      'cover.tilt_only',
      'goToTiltPercentage',
    );
    expect(callServiceSpy).toHaveBeenCalledExactlyOnceWith('cover', 'close_cover_tilt', 'cover.tilt_only');
    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: liftTilt, request: { tiltPercent100thsValue: 3000 }, cluster: 'windowCovering', attributes: {} },
      'cover.venetian',
      'goToTiltPercentage',
    );
    expect(callServiceSpy).toHaveBeenCalledExactlyOnceWith('cover', 'set_cover_tilt_position', 'cover.venetian', { tilt_position: 70 });

    // Lift and tilt cover: open uses the lift service, stop also stops the tilt only when the tilt is moving
    vi.clearAllMocks();
    await haPlatform.commandHandler({ endpoint: liftTilt, request: {}, cluster: 'windowCovering', attributes: {} }, 'cover.venetian', 'upOrOpen');
    expect(callServiceSpy).toHaveBeenCalledTimes(1);
    expect(callServiceSpy).toHaveBeenCalledWith('cover', 'open_cover', 'cover.venetian', undefined);
    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: liftTilt, request: {}, cluster: 'windowCovering', attributes: { targetPositionTiltPercent100ths: 3000, currentPositionTiltPercent100ths: 5000 } },
      'cover.venetian',
      'stopMotion',
    );
    expect(callServiceSpy).toHaveBeenCalledTimes(2);
    expect(callServiceSpy).toHaveBeenCalledWith('cover', 'stop_cover_tilt', 'cover.venetian');
    expect(callServiceSpy).toHaveBeenCalledWith('cover', 'stop_cover', 'cover.venetian', undefined);
    vi.clearAllMocks();
    await haPlatform.commandHandler(
      { endpoint: liftTilt, request: {}, cluster: 'windowCovering', attributes: { targetPositionTiltPercent100ths: 5000, currentPositionTiltPercent100ths: 5000 } },
      'cover.venetian',
      'stopMotion',
    );
    expect(callServiceSpy).toHaveBeenCalledTimes(1);
    expect(callServiceSpy).toHaveBeenCalledWith('cover', 'stop_cover', 'cover.venetian', undefined);

    // Tilt only cover update: the movement goes to the tilt field and the tilt position is converted
    const tiltState = { entity_id: 'cover.tilt_only', state: 'opening', attributes: { supported_features: 240, current_tilt_position: 30 } } as unknown as HassState;
    vi.clearAllMocks();
    await haPlatform.updateHandler('tiltCovers', 'cover.tilt_only', tiltState, tiltState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(
      WindowCovering.id,
      'operationalStatus',
      { global: WindowCovering.MovementStatus.Opening, tilt: WindowCovering.MovementStatus.Opening },
      device.log,
    );
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering.id, 'currentPositionTiltPercent100ths', 7000, tiltOnly.log);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering.id, 'targetPositionTiltPercent100ths', 7000, tiltOnly.log);

    // Tilt only cover closed without current_tilt_position => tilt fully closed
    vi.clearAllMocks();
    await haPlatform.updateHandler('tiltCovers', 'cover.tilt_only', tiltState, { ...tiltState, state: 'closed', attributes: { supported_features: 240 } } as unknown as HassState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering, 'currentPositionTiltPercent100ths', 10000, tiltOnly.log);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering, 'targetPositionTiltPercent100ths', 10000, tiltOnly.log);

    // Lift and tilt cover update: both positions are converted and the tilt is not derived from the state
    const venetianState = {
      entity_id: 'cover.venetian',
      state: 'closed',
      attributes: { supported_features: 255, current_position: 0, current_tilt_position: 50 },
    } as unknown as HassState;
    vi.clearAllMocks();
    await haPlatform.updateHandler('tiltCovers', 'cover.venetian', venetianState, venetianState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering.id, 'currentPositionLiftPercent100ths', 10000, liftTilt.log);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering.id, 'currentPositionTiltPercent100ths', 5000, liftTilt.log);
    vi.clearAllMocks();
    await haPlatform.updateHandler('tiltCovers', 'cover.venetian', venetianState, {
      ...venetianState,
      attributes: { supported_features: 255, current_position: 0 },
    } as unknown as HassState);
    expect(setAttributeMatterbridgeEndpointSpy).not.toHaveBeenCalledWith(expect.anything(), 'currentPositionTiltPercent100ths', expect.anything(), expect.anything());

    haPlatform.matterbridgeDevices.delete('tiltCovers');
  });

  it('should fail calling onStart with reason', async () => {
    connectSpy.mockImplementationOnce(async () => {
      console.log(`Mocked connect failure`);
      return Promise.reject(new Error('Connection failed'));
    });
    expect(haPlatform).toBeDefined();
    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerErrorSpy).toHaveBeenCalledWith(`Error connecting to Home Assistant at ${CYAN}http://homeassistant.local:8123${nf}: Connection failed`);
  });

  it('should call onStart with reason', async () => {
    expect(haPlatform).toBeDefined();
    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Platform ${mockConfig.name} started successfully`);
    expect(savePayloadMock).toHaveBeenCalled();
    expect(writeReportMock).toHaveBeenCalled();
  });

  it('should receive events from ha', async () => {
    haPlatform.isConfigured = true;
    haPlatform.ha.emit('connected', '2024.09.1');
    await wait(100);
    expect(loggerNoticeSpy).toHaveBeenCalledWith(`Connected to Home Assistant 2024.09.1`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Fetched data from Home Assistant successfully`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Subscribed to Home Assistant events successfully with id 15`);
    haPlatform.isConfigured = false;

    vi.clearAllMocks();
    fetchDataSpy.mockImplementationOnce(async () => {
      return Promise.reject(new Error('FetchData failed'));
    });
    haPlatform.ha.emit('connected', '2024.09.1');
    await wait(100);
    expect(loggerNoticeSpy).toHaveBeenCalledWith(`Connected to Home Assistant 2024.09.1`);
    expect(loggerErrorSpy).toHaveBeenCalledWith(`Error fetching data from Home Assistant: FetchData failed`);

    vi.clearAllMocks();
    subscribeSpy.mockImplementationOnce(async () => {
      return Promise.reject(new Error('Subscribe failed'));
    });
    haPlatform.ha.emit('connected', '2024.09.1');
    await wait(100);
    expect(loggerNoticeSpy).toHaveBeenCalledWith(`Connected to Home Assistant 2024.09.1`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Fetched data from Home Assistant successfully`);
    expect(loggerErrorSpy).toHaveBeenCalledWith(`Error subscribing to Home Assistant events: Subscribe failed`);

    haPlatform.isConfigured = true;
    haPlatform.ha.emit('disconnected', 'Jest test');
    expect(loggerWarnSpy).toHaveBeenCalledWith(`Disconnected from Home Assistant`);
    haPlatform.isConfigured = false;

    haPlatform.ha.emit('disconnected', 'Jest test');
    expect(loggerWarnSpy).toHaveBeenCalledWith(`Disconnected from Home Assistant`);

    haPlatform.ha.emit('subscribed');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Subscribed to Home Assistant events`);
    haPlatform.ha.emit('config', { unit_system: { temperature: '°C', pressure: 'Pa' } } as unknown as HassConfig);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuration received from Home Assistant`));
    haPlatform.ha.emit('services', {});
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Services received from Home Assistant`);
    haPlatform.ha.emit('states', []);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`States received from Home Assistant`);
    haPlatform.ha.emit('devices', []);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Devices received from Home Assistant`);
    haPlatform.ha.emit('entities', []);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Entities received from Home Assistant`);
    haPlatform.ha.emit('areas', []);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Areas received from Home Assistant`);
    haPlatform.ha.emit('labels', []);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Labels received from Home Assistant`);
  });

  it('should subscribe only to the exported entities with subscribeExportedEntitiesOnly', async () => {
    const subscribeEntitiesSpy = vi.spyOn(HomeAssistant.prototype, 'subscribeEntities').mockImplementation(async (entityIds: string[]) => {
      console.log(`Mocked HomeAssistant.subscribeEntities: ${entityIds.join(', ')}`);
      return Promise.resolve(16);
    });
    haPlatform.config.subscribeExportedEntitiesOnly = true;

    // First connection: the exported entities are not known yet, so only the config and registry events are subscribed
    haPlatform.ha.emit('connected', '2024.09.1');
    await wait(100);
    expect(subscribeSpy).toHaveBeenCalledTimes(5);
    for (const event of ['core_config_updated', 'device_registry_updated', 'entity_registry_updated', 'area_registry_updated', 'label_registry_updated']) {
      expect(subscribeSpy).toHaveBeenCalledWith(event);
    }
    expect(subscribeEntitiesSpy).not.toHaveBeenCalled();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Subscribed to Home Assistant events successfully with id 15`);

    // Reconnection: the exported entities are known
    vi.clearAllMocks();
    haPlatform.endpointNames.set('switch.exported', '');
    haPlatform.endpointNames.set('light.exported', 'light.exported');
    haPlatform.ha.emit('connected', '2024.09.1');
    await wait(100);
    expect(subscribeSpy).toHaveBeenCalledTimes(5);
    expect(subscribeEntitiesSpy).toHaveBeenCalledWith(['switch.exported', 'light.exported']);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Subscribed to the state changes of 2 exported entities with id 16`);

    // The subscription of the exported entities fails
    vi.clearAllMocks();
    subscribeEntitiesSpy.mockImplementationOnce(async () => Promise.reject(new Error('Subscribe entities failed')));
    haPlatform.ha.emit('connected', '2024.09.1');
    await wait(100);
    expect(loggerErrorSpy).toHaveBeenCalledWith(`Error subscribing to the state changes of the exported entities: Subscribe entities failed`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Subscribed to Home Assistant events successfully with id 15`);

    // onStart subscribes to the exported entities once they are known (none here)
    vi.clearAllMocks();
    haPlatform.endpointNames.clear();
    await haPlatform.onStart('Test reason');
    expect(subscribeEntitiesSpy).not.toHaveBeenCalled();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`No exported entities: not subscribing to state changes`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Platform ${mockConfig.name} started successfully`);

    haPlatform.config.subscribeExportedEntitiesOnly = false;
    subscribeEntitiesSpy.mockRestore();
  });

  it('should not register any devices and individual entities with label filter name', async () => {
    expect(haPlatform).toBeDefined();

    mockData.devices.forEach((d) => haPlatform.ha.hassDevices.set(d.id, d));
    mockData.entities.forEach((e) => haPlatform.ha.hassEntities.set(e.id, e));
    mockData.states.forEach((s) => haPlatform.ha.hassStates.set(s.entity_id, s));
    mockData.areas.forEach((a) => haPlatform.ha.hassAreas.set(a.area_id, a));
    mockData.labels.forEach((l) => haPlatform.ha.hassLabels.set(l.label_id, l));

    mockConfig.filterByArea = 'not existing';
    mockConfig.filterByLabel = 'not existing';
    haPlatform.config.filterByArea = 'not existing';
    haPlatform.config.filterByLabel = 'not existing';

    haPlatform.ha.emit('areas', Array.from(haPlatform.ha.hassAreas.values()));
    await wait(100); // Allow async event handling to complete
    expect(loggerWarnSpy).toHaveBeenCalledWith(`Area "not existing" not found in Home Assistant. Filter by area will discard all devices and entities.`);

    haPlatform.ha.emit('labels', Array.from(haPlatform.ha.hassLabels.values()));
    await wait(100); // Allow async event handling to complete
    expect(loggerWarnSpy).toHaveBeenCalledWith(`Label "not existing" not found in Home Assistant. Filter by label will discard all devices and entities.`);
    vi.clearAllMocks();

    mockConfig.filterByArea = 'Living Room';
    mockConfig.filterByLabel = 'Label 1';
    haPlatform.config.filterByArea = 'Living Room';
    haPlatform.config.filterByLabel = 'Label 1';

    haPlatform.ha.emit('areas', Array.from(haPlatform.ha.hassAreas.values()));
    await wait(100); // Allow async event handling to complete
    expect(loggerNoticeSpy).toHaveBeenCalledWith(`Filtering by area: ${CYAN}Living Room${nf}`);
    vi.clearAllMocks();

    haPlatform.ha.emit('labels', Array.from(haPlatform.ha.hassLabels.values()));
    await wait(100); // Allow async event handling to complete
    expect(loggerNoticeSpy).toHaveBeenCalledWith(`Filtering by label: ${CYAN}Label 1${nf}`);

    // Reset configuration and filters to test filter on device
    vi.clearAllMocks();
    mockConfig.filterByArea = '';
    mockConfig.filterByLabel = 'Label 1';
    haPlatform.config.filterByArea = '';
    haPlatform.config.filterByLabel = 'Label 1';

    haPlatform.ha.emit('labels', Array.from(haPlatform.ha.hassLabels.values()));
    await wait(100); // Allow async event handling to complete
    expect(loggerNoticeSpy).toHaveBeenCalledWith(`Filtering by label: ${CYAN}Label 1${nf}`);
    vi.clearAllMocks();

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`doesn't have the label`));
    expect(haPlatform.matterbridgeDevices.size).toBe(0);

    // Reset configuration and filters to test filter on device entities
    vi.clearAllMocks();
    mockData.devices.forEach((d) => haPlatform.ha.hassDevices.set(d.id, { ...d, labels: ['label_id_1'] }));
    mockConfig.filterByArea = '';
    mockConfig.filterByLabel = 'Label 1';
    haPlatform.config.filterByArea = '';
    haPlatform.config.filterByLabel = 'Label 1';

    haPlatform.ha.emit('labels', Array.from(haPlatform.ha.hassLabels.values()));
    await wait(100); // Allow async event handling to complete
    expect(loggerNoticeSpy).toHaveBeenCalledWith(`Filtering by label: ${CYAN}Label 1${nf}`);
    vi.clearAllMocks();

    await haPlatform.onStart();

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: no reason provided...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`doesn't have the label`));
    expect(haPlatform.matterbridgeDevices.size).toBe(25);

    await haPlatform.unregisterAllDevices();
    mockConfig.filterByArea = '';
    mockConfig.filterByLabel = '';
    haPlatform.config.filterByArea = '';
    haPlatform.config.filterByLabel = '';
  });

  it('should register a device with label filter', async () => {
    expect(haPlatform).toBeDefined();

    mockData.devices.forEach((d) => haPlatform.ha.hassDevices.set(d.id, d));
    mockData.entities.forEach((e) => haPlatform.ha.hassEntities.set(e.id, e));
    mockData.states.forEach((s) => haPlatform.ha.hassStates.set(s.entity_id, s));
    mockData.areas.forEach((a) => haPlatform.ha.hassAreas.set(a.area_id, a));
    mockData.labels.forEach((l) => haPlatform.ha.hassLabels.set(l.label_id, l));

    mockData.devices.filter((d) => d.name === '1PM Plus II').forEach((d) => haPlatform.ha.hassDevices.set(d.id, { ...d, labels: ['label_id_1'] }));
    mockConfig.filterByArea = '';
    mockConfig.filterByLabel = 'Label 1';
    haPlatform.config.filterByArea = '';
    haPlatform.config.filterByLabel = 'Label 1';

    await haPlatform.onStart();

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: no reason provided...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`doesn't have the label`));
    expect(haPlatform.matterbridgeDevices.size).toBe(1);

    await haPlatform.unregisterAllDevices();
    mockConfig.filterByArea = '';
    mockConfig.filterByLabel = '';
    haPlatform.config.filterByArea = '';
    haPlatform.config.filterByLabel = '';
  });

  it('should register a device with 1 entity label filter', async () => {
    expect(haPlatform).toBeDefined();

    mockData.devices.forEach((d) => haPlatform.ha.hassDevices.set(d.id, d));
    mockData.entities.forEach((e) => haPlatform.ha.hassEntities.set(e.id, e));
    mockData.states.forEach((s) => haPlatform.ha.hassStates.set(s.entity_id, s));
    mockData.areas.forEach((a) => haPlatform.ha.hassAreas.set(a.area_id, a));
    mockData.labels.forEach((l) => haPlatform.ha.hassLabels.set(l.label_id, l));

    mockData.entities
      .filter((e) => e.entity_id === 'sensor.my_shelly_1pm_plus_ii_switch_0_current')
      .forEach((e) => haPlatform.ha.hassEntities.set(e.id, { ...e, labels: ['label_id_1'] }));
    mockConfig.filterByArea = '';
    mockConfig.filterByLabel = 'Label 1';
    haPlatform.config.filterByArea = '';
    haPlatform.config.filterByLabel = 'Label 1';

    await haPlatform.onStart();

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: no reason provided...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`doesn't have the label`));
    expect(haPlatform.matterbridgeDevices.size).toBe(1);

    await haPlatform.unregisterAllDevices();
    mockConfig.filterByArea = '';
    mockConfig.filterByLabel = '';
    haPlatform.config.filterByArea = '';
    haPlatform.config.filterByLabel = '';
  });

  it('should not register any devices and individual entities without white lists', async () => {
    expect(haPlatform).toBeDefined();

    mockData.devices.forEach((d) => haPlatform.ha.hassDevices.set(d.id, d));
    mockData.entities.forEach((e) => haPlatform.ha.hassEntities.set(e.id, e));
    mockData.states.forEach((s) => haPlatform.ha.hassStates.set(s.entity_id, s));
    mockData.areas.forEach((a) => haPlatform.ha.hassAreas.set(a.area_id, a));
    mockData.labels.forEach((l) => haPlatform.ha.hassLabels.set(l.label_id, l));

    mockConfig.whiteList = ['1PM Plus II'];
    mockConfig.blackList = [];
    mockConfig.deviceEntityBlackList = { '1PM Plus II': ['sensor.my_shelly_1pm_plus_ii_switch_0_current'] };

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);

    mockConfig.whiteList = [];
    mockConfig.blackList = [];
    mockConfig.deviceEntityBlackList = {};
    haPlatform.matterbridgeDevices.clear();
  });

  it('should not register an individual entity without state', async () => {
    const entity = {
      id: '0123456789abcdef',
      entity_id: 'scene.turn_off_all_lights',
      device_id: null,
      disabled_by: null,
      original_name: 'Turn off all lights',
      name: 'turn_off_all_lights',
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);

    await haPlatform.onStart('Test reason');

    expect(loggerDebugSpy).toHaveBeenCalledWith(`Individual entity ${CYAN}${entity.entity_id}${db}: state not found. Skipping...`);
  });

  it('should not register an individual entity with unsupported domain', async () => {
    const entity = {
      id: '0123456789abcdef',
      entity_id: 'timer.my_timer',
      device_id: null,
      disabled_by: null,
      original_name: 'My Timer',
      name: 'my_timer',
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);

    await haPlatform.onStart('Test reason');

    expect(loggerDebugSpy).toHaveBeenCalledWith(`Individual entity ${CYAN}${entity.entity_id}${db} has unsupported domain ${CYAN}timer${db}. Skipping...`);
  });

  it('should not register an individual entity with device_id', async () => {
    expect(haPlatform).toBeDefined();

    const entity = {
      id: '0123456789abcdef',
      entity_id: 'scene.turn_off_all_lights',
      disabled_by: null,
      original_name: 'Turn off all lights',
      name: 'turn_off_all_lights',
      device_id: 'device1',
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);
    const state = {
      state: 'off',
    } as HassState;
    haPlatform.ha.hassStates.set(entity.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).not.toHaveBeenCalledWith(expect.stringContaining(`Creating device for individual entity`));
  });

  it('should not register an individual entity with no name', async () => {
    expect(haPlatform).toBeDefined();

    const entity = {
      id: '0123456789abcdef',
      entity_id: 'scene.turn_off_all_lights',
      device_id: null,
      disabled_by: null,
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);
    const state = {
      state: 'off',
    } as HassState;
    haPlatform.ha.hassStates.set(entity.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerDebugSpy).toHaveBeenCalledWith(`Individual entity ${CYAN}${entity.entity_id}${db} has no valid name. Skipping...`);
  });

  it('should not register an individual entity with the same name', async () => {
    expect(haPlatform).toBeDefined();

    const entity = {
      id: '0123456789abcdef',
      entity_id: 'scene.turn_off_all_lights',
      device_id: null,
      disabled_by: null,
      name: 'Turn off all lights',
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);
    const state = {
      state: 'off',
    } as HassState;
    haPlatform.ha.hassStates.set(entity.entity_id, state);

    expect(entity.name).toBeDefined();
    if (!entity.name) return;
    const device = new MatterbridgeEndpoint([onOffPlugInUnit, bridgedNode], { id: 'test' }, true)
      .createDefaultBridgedDeviceBasicInformationClusterServer(entity.name, entity.entity_id)
      .addRequiredClusterServers();
    await haPlatform.registerDevice(device);
    await haPlatform.onStart('Test reason');

    expect(loggerWarnSpy).toHaveBeenCalledWith(`Individual entity "${CYAN}${entity.name}${wr}" already exists as a registered device. Please change the name in Home Assistant`);
    await haPlatform.unregisterDevice(device);
  });

  it('should not register an individual entity with the same name and friendly name', async () => {
    expect(haPlatform).toBeDefined();

    haPlatform.config.splitNameStrategy = 'Friendly name';
    const entity = {
      id: '0123456789abcdef',
      entity_id: 'scene.turn_off_all_lights',
      device_id: null,
      disabled_by: null,
      name: 'Turn off all lights',
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);
    const state = {
      state: 'off',
      attributes: { friendly_name: 'Friendly Turn off all lights' },
    } as HassState;
    haPlatform.ha.hassStates.set(entity.entity_id, state);

    expect(entity.name).toBeDefined();
    if (!entity.name) return;
    const device = new MatterbridgeEndpoint([onOffPlugInUnit, bridgedNode], { id: 'test' }, true)
      .createDefaultBridgedDeviceBasicInformationClusterServer(entity.name, entity.entity_id)
      .addRequiredClusterServers();
    await haPlatform.registerDevice(device);
    await haPlatform.onStart('Test reason');

    await haPlatform.unregisterDevice(device);

    haPlatform.config.splitNameStrategy = 'Entity name';
  });

  it('should register a Scene entity', async () => {
    expect(haPlatform).toBeDefined();

    let entity: HassEntity | undefined;
    mockData.entities.forEach((e) => {
      if (e.original_name === 'Turn off all lights') entity = e;
    });
    expect(entity).toBeDefined();
    if (!entity) return;
    haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    haPlatform.ha.hassStates.set(entity.entity_id, {
      state: 'off',
      entity_id: entity.entity_id,
    } as unknown as HassState);

    haPlatform.config.namePostfix = 'JST';
    haPlatform.config.postfix = 'JST';
    await haPlatform.onStart('Test reason');
    haPlatform.config.namePostfix = '';
    haPlatform.config.postfix = '';

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for individual entity ${idn}${entity.original_name}${rs}${nf} domain ${CYAN}scene${nf} name ${CYAN}turn_off_all_lights${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${entity.original_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    vi.clearAllMocks();
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)).toBeDefined();
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)?.getChildEndpoints()).toHaveLength(0);
    await haPlatform.updateHandler(entity.entity_id, entity.entity_id, { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));

    const device = haPlatform.matterbridgeDevices.get(entity.entity_id);
    expect(device).toBeDefined();
    if (!device) return;
    expect(haPlatform.endpointNames.get(entity.entity_id)).toBe('');
    await executeOnCommand(device, true);
    await device.executeCommandHandler('off', {}, 'onOff', {} as any, device);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring platform`));
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${entity.entity_id}${db}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`configured successfully`));

    await haPlatform.onChangeLoggerLevel(LogLevel.DEBUG);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Changing logger level of platform ${mockConfig.name} to ${LogLevel.DEBUG}...`));
    expect(haPlatform.matterbridgeDevices.size).toBeGreaterThan(0);
  });

  it('should register a Script entity', async () => {
    expect(haPlatform).toBeDefined();

    let entity: HassEntity | undefined;
    mockData.entities.forEach((e) => {
      if (e.original_name === 'Increase brightness') entity = e;
    });
    expect(entity).toBeDefined();
    if (!entity) return;
    haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    haPlatform.ha.hassStates.set(entity.entity_id, {
      state: 'off',
      entity_id: entity.entity_id,
    } as HassState);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for individual entity ${idn}${entity.original_name}${rs}${nf} domain ${CYAN}script${nf} name ${CYAN}increase_brightness${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${entity.original_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    vi.clearAllMocks();
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)).toBeDefined();
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)?.getChildEndpoints()).toHaveLength(0);
    await haPlatform.updateHandler(entity.entity_id, entity.entity_id, { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));

    const device = haPlatform.matterbridgeDevices.get(entity.entity_id);
    expect(device).toBeDefined();
    if (!device) return;
    expect(haPlatform.endpointNames.get(entity.entity_id)).toBe('');
    await executeOnCommand(device, true);
    await device.executeCommandHandler('off', {}, 'onOff', {} as any, device);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring platform`));
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${entity.entity_id}${db}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`configured successfully`));
  });

  it('should register an Automation entity', async () => {
    expect(haPlatform).toBeDefined();

    let entity: HassEntity | undefined;
    mockData.entities.forEach((e) => {
      if (e.original_name === 'Turn off all switches') entity = e;
    });
    expect(entity).toBeDefined();
    if (!entity) return;
    haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    haPlatform.ha.hassStates.set(entity.entity_id, {
      state: 'off',
      entity_id: entity.entity_id,
    } as HassState);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for individual entity ${idn}${entity.original_name}${rs}${nf} domain ${CYAN}automation${nf} name ${CYAN}turn_off_all_switches${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${entity.original_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    vi.clearAllMocks();
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)).toBeDefined();
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)?.getChildEndpoints()).toHaveLength(0);
    await haPlatform.updateHandler(entity.entity_id, entity.entity_id, { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));

    const device = haPlatform.matterbridgeDevices.get(entity.entity_id);
    expect(device).toBeDefined();
    if (!device) return;
    expect(haPlatform.endpointNames.get(entity.entity_id)).toBe('');
    await executeOnCommand(device, true);
    await device.executeCommandHandler('off', {}, 'onOff', {} as any, device);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring platform`));
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${entity.entity_id}${db}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`configured successfully`));
  });

  it('should register an input_boolean helper entity', async () => {
    expect(haPlatform).toBeDefined();

    let entity: HassEntity | undefined;
    mockData.entities.forEach((e) => {
      if (e.original_name === 'Boolean helper') entity = e;
    });
    expect(entity).toBeDefined();
    if (!entity) return;
    haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    haPlatform.ha.hassStates.set(entity.entity_id, {
      state: 'off',
      entity_id: entity.entity_id,
    } as HassState);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for individual entity ${idn}${entity.original_name}${rs}${nf} domain ${CYAN}input_boolean${nf} name ${CYAN}boolean_helper${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${entity.original_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    vi.clearAllMocks();
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)).toBeDefined();
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)?.getChildEndpoints()).toHaveLength(0);
    await haPlatform.updateHandler(entity.entity_id, entity.entity_id, { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));

    const device = haPlatform.matterbridgeDevices.get(entity.entity_id);
    expect(device).toBeDefined();
    if (!device) return;
    expect(haPlatform.endpointNames.get(entity.entity_id)).toBe('');
    await executeOnCommand(device, false);
    await device.executeCommandHandler('off', {}, 'onOff', {} as any, device);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring platform`));
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${entity.entity_id}${db}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`configured successfully`));
  });

  it('should register an input_button helper entity', async () => {
    expect(haPlatform).toBeDefined();

    let entity: HassEntity | undefined;
    mockData.entities.forEach((e) => {
      if (e.original_name === 'Button helper') entity = e;
    });
    expect(entity).toBeDefined();
    if (!entity) return;
    haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    haPlatform.ha.hassStates.set(entity.entity_id, {
      state: 'off',
      entity_id: entity.entity_id,
    } as HassState);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for individual entity ${idn}${entity.original_name}${rs}${nf} domain ${CYAN}input_button${nf} name ${CYAN}button_helper${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${entity.original_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    vi.clearAllMocks();
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)).toBeDefined();
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)?.getChildEndpoints()).toHaveLength(0);
    await haPlatform.updateHandler(entity.entity_id, entity.entity_id, { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));

    const device = haPlatform.matterbridgeDevices.get(entity.entity_id);
    expect(device).toBeDefined();
    if (!device) return;
    expect(haPlatform.endpointNames.get(entity.entity_id)).toBe('');
    await executeOnCommand(device, true);
    await device.executeCommandHandler('off', {}, 'onOff', {} as any, device);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring platform`));
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${entity.entity_id}${db}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`configured successfully`));
  });

  it('should register a button individual entity', async () => {
    expect(haPlatform).toBeDefined();
    const entity = {
      id: '0123456789abcdef',
      entity_id: 'button.restart_router',
      device_id: null,
      disabled_by: null,
      name: 'Restart router',
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);
    const state = {
      entity_id: entity.entity_id,
      state: 'unknown',
      attributes: { friendly_name: 'Friendly Restart router' },
    } as HassState;
    haPlatform.ha.hassStates.set(entity.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device for individual entity ${idn}${entity.name}${rs}${nf} domain ${CYAN}button${nf} name ${CYAN}restart_router${nf}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${entity.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    vi.clearAllMocks();
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)).toBeDefined();
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)?.getChildEndpoints()).toHaveLength(0);
    await haPlatform.updateHandler(entity.entity_id, entity.entity_id, { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));

    const device = haPlatform.matterbridgeDevices.get(entity.entity_id);
    expect(device).toBeDefined();
    if (!device) return;
    expect(haPlatform.endpointNames.get(entity.entity_id)).toBe('');
    await executeOnCommand(device, true);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring platform`));
    expect(loggerDebugSpy).not.toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${entity.entity_id}${db}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`configured successfully`));
  });

  it('should register a Switch template entity', async () => {
    expect(haPlatform).toBeDefined();

    let entity: HassEntity | undefined;
    mockData.entities.forEach((e) => {
      if (e.original_name === 'My Template Switch') entity = e;
    });
    expect(entity).toBeDefined();
    if (!entity) return;
    haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    haPlatform.ha.hassStates.set(entity.entity_id, {
      state: 'off',
      attributes: { friendly_name: 'My Template Switch' },
      entity_id: entity.entity_id,
    } as HassState);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for individual entity ${idn}${entity.original_name}${rs}${nf} domain ${CYAN}switch${nf} name ${CYAN}my_template_switch${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${entity.original_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    vi.clearAllMocks();
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)).toBeDefined();
    expect(haPlatform.matterbridgeDevices.get(entity.entity_id)?.getChildEndpoints()).toHaveLength(0);
    await haPlatform.updateHandler(entity.entity_id, entity.entity_id, { state: 'off' } as HassState, { state: 'on' } as HassState);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));

    const device = haPlatform.matterbridgeDevices.get(entity.entity_id);
    expect(device).toBeDefined();
    if (!device) return;
    expect(haPlatform.endpointNames.get(entity.entity_id)).toBe('');
    await executeOnCommand(device, false);
    await device.executeCommandHandler('off', {}, 'onOff', {} as any, device);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring platform`));
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${entity.entity_id}${db}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`configured successfully`));
  });

  it('should not register a Switch template entity if create fails', async () => {
    expect(haPlatform).toBeDefined();

    let entity: HassEntity | undefined;
    mockData.entities.forEach((e) => {
      if (e.original_name === 'My Template Switch') entity = e;
    });
    expect(entity).toBeDefined();
    if (!entity) return;
    entity.name = 'Template Switch';
    haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    haPlatform.ha.hassStates.set(entity.entity_id, {
      state: 'off',
      attributes: { friendly_name: 'Template Switch' },
      entity_id: entity.entity_id,
    } as HassState);

    vi.spyOn(MutableDevice.prototype, 'create').mockImplementationOnce(() => {
      throw new Error('Jest test');
    });

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for individual entity ${idn}${entity.name}${rs}${nf} domain ${CYAN}switch${nf} name ${CYAN}my_template_switch${nf}`,
    );
    expect(loggerDebugSpy).not.toHaveBeenCalledWith(`Registering device ${dn}${entity.name}${db}...`);
    expect(loggerErrorSpy).toHaveBeenCalledWith(expect.stringContaining(`Failed to register device ${dn}${entity.name}${er}: Jest test`));
    expect(matterbridge.addBridgedEndpoint).not.toHaveBeenCalled();
  });

  it('should not register a Switch device if entry_type is service', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Switch') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    device.entry_type = 'service'; // Simulate a service entry type
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerDebugSpy).toHaveBeenCalledWith(`Device ${CYAN}${device.name}${db} is a service. Skipping...`);
    device.entry_type = null;
  });

  it('should not register a Switch device if has no name', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Switch') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    device.name = null; // Simulate no name
    device.name_by_user = null; // Simulate no user-defined name
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerDebugSpy).toHaveBeenCalledWith(`Device ${CYAN}${device.name}${db} has not valid name. Skipping...`);
    device.name = 'Switch';
  });

  it('should not register a Switch device if has no entities', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Switch') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);

    await haPlatform.onStart('Test reason');

    expect(loggerDebugSpy).toHaveBeenCalledWith(`Device ${CYAN}${device.name}${db} has no entities. Skipping...`);
  });

  it('should not register a Switch device if has the same name', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Switch') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    expect(device.name).toBeDefined();
    if (!device.name) return;
    const mbdevice = new MatterbridgeEndpoint([onOffPlugInUnit, bridgedNode], { id: 'test' }, true)
      .createDefaultBridgedDeviceBasicInformationClusterServer(device.name, device.id)
      .addRequiredClusterServers();
    await haPlatform.registerDevice(mbdevice);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Allow async event handling to complete

    expect(loggerWarnSpy).toHaveBeenCalledWith(`Device "${CYAN}${device.name}${wr}" already exists as a registered device. Please change the name in Home Assistant`);

    await haPlatform.unregisterDevice(mbdevice);
  });

  it('should not register a Switch device if has no state', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Switch') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    // for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Allow async event handling to complete

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`state not found. Skipping...`));
  });

  it('should not register a Switch device if create fails', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Switch') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    vi.spyOn(MutableDevice.prototype, 'create').mockImplementationOnce(() => {
      throw new Error('Jest test');
    });

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(loggerErrorSpy).toHaveBeenCalledWith(expect.stringContaining(`Failed to register device ${dn}${device.name}${er}: Jest test`));
    expect(matterbridge.addBridgedEndpoint).not.toHaveBeenCalled();
  });

  it('should register a Switch device from ha with a split contact entity and filter by label', async () => {
    expect(haPlatform).toBeDefined();

    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: ['matterbridge_select'],
      name: 'Switch with contact sensor',
      name_by_user: null,
    } as unknown as HassDevice;

    const switchEntity = {
      area_id: null,
      device_id: device.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.door_contact',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: ['matterbridge_select'],
      name: null,
      original_name: 'Switch with contact',
    } as unknown as HassEntity;

    const switchState = {
      entity_id: switchEntity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch with contact',
      },
    } as unknown as HassState;

    const contactEntity = {
      area_id: null,
      device_id: device.id,
      entity_category: null,
      entity_id: 'binary_sensor.door_contact',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: ['matterbridge_select', 'split'],
      name: null,
      original_name: 'Switch Contact Sensor',
      disabled_by: null,
    } as unknown as HassEntity;

    const contactState = {
      entity_id: contactEntity.entity_id,
      state: 'off', // 'on' for detected, 'off' for not detected
      attributes: {
        device_class: 'door',
        friendly_name: 'Switch Contact Sensor',
      },
    } as unknown as HassState;

    const unsupportedEntity = {
      area_id: null,
      device_id: device.id,
      entity_category: null,
      entity_id: 'unsupported.entity',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: ['matterbridge_select', 'split'],
      name: null,
      original_name: 'Unsupported Entity',
      disabled_by: null,
    } as unknown as HassEntity;

    const nostateEntity = {
      area_id: null,
      device_id: device.id,
      entity_category: null,
      entity_id: 'sensor.no_state_entity',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: ['matterbridge_select', 'split'],
      name: null,
      original_name: 'No State Entity',
      disabled_by: null,
    } as unknown as HassEntity;

    const nonameEntity = {
      area_id: null,
      device_id: device.id,
      entity_category: null,
      entity_id: 'sensor.no_name_entity',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: ['matterbridge_select', 'split'],
      name: null,
      original_name: null,
      disabled_by: null,
    } as unknown as HassEntity;

    const nonameState = {
      entity_id: nonameEntity.entity_id,
      state: 'off', // 'on' for detected, 'off' for not detected
      attributes: {
        device_class: 'door',
      },
    } as unknown as HassState;

    const duplicatednameEntity = {
      area_id: null,
      device_id: device.id,
      entity_category: null,
      entity_id: 'binary_sensor.door_contact_2',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: ['matterbridge_select', 'split'],
      name: null,
      original_name: 'Switch Contact Sensor',
      disabled_by: null,
    } as unknown as HassEntity;

    const duplicatednameState = {
      entity_id: duplicatednameEntity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch Contact Sensor',
      },
    } as unknown as HassState;

    const switch2Entity = {
      area_id: null,
      device_id: device.id,
      entity_category: null,
      entity_id: 'switch.door_contact_2',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: ['matterbridge_select', 'split'],
      name: null,
      original_name: 'Switch with contact 2',
      disabled_by: null,
    } as unknown as HassEntity;

    const switch2State = {
      entity_id: switch2Entity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch with contact 2',
      },
    } as unknown as HassState;

    const temperatureEntity = {
      area_id: null,
      device_id: device.id,
      entity_category: null,
      entity_id: 'sensor.door_contact_temperature',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: ['matterbridge_select', 'split'],
      name: null,
      original_name: 'Switch with contact temperature',
      disabled_by: null,
    } as unknown as HassEntity;

    const temperatureState = {
      entity_id: temperatureEntity.entity_id,
      state: '25',
      attributes: {
        unit_of_measurement: '°C',
        state_class: 'measurement',
        device_class: 'temperature',
        friendly_name: 'Switch with contact temperature',
      },
    } as unknown as HassState;

    const humidityEntity = {
      area_id: null,
      device_id: device.id,
      entity_category: null,
      entity_id: 'sensor.door_contact_humidity',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: ['split'],
      name: null,
      original_name: 'Switch with contact humidity',
      disabled_by: null,
    } as unknown as HassEntity;

    const humidityState = {
      entity_id: humidityEntity.entity_id,
      state: '45',
      attributes: {
        unit_of_measurement: '%',
        state_class: 'measurement',
        device_class: 'humidity',
        friendly_name: 'Switch with contact humidity',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(device.id, device);
    haPlatform.ha.hassEntities.set(switchEntity.entity_id, switchEntity);
    haPlatform.ha.hassStates.set(switchState.entity_id, switchState);
    haPlatform.ha.hassEntities.set(contactEntity.entity_id, contactEntity);
    haPlatform.ha.hassStates.set(contactState.entity_id, contactState);
    haPlatform.ha.hassEntities.set(unsupportedEntity.entity_id, unsupportedEntity);
    haPlatform.ha.hassEntities.set(nostateEntity.entity_id, nostateEntity);
    haPlatform.ha.hassEntities.set(nonameEntity.entity_id, nonameEntity);
    haPlatform.ha.hassStates.set(nonameEntity.entity_id, nonameState);
    haPlatform.ha.hassEntities.set(duplicatednameEntity.entity_id, duplicatednameEntity);
    haPlatform.ha.hassStates.set(duplicatednameEntity.entity_id, duplicatednameState);
    haPlatform.ha.hassEntities.set(switch2Entity.entity_id, switch2Entity);
    haPlatform.ha.hassStates.set(switch2State.entity_id, switch2State);
    haPlatform.ha.hassEntities.set(temperatureEntity.entity_id, temperatureEntity);
    haPlatform.ha.hassStates.set(temperatureState.entity_id, temperatureState);
    haPlatform.ha.hassEntities.set(humidityEntity.entity_id, humidityEntity);
    haPlatform.ha.hassStates.set(humidityState.entity_id, humidityState);

    // await setDebug(true);

    haPlatform.config.filterByArea = '';
    haPlatform.config.filterByLabel = 'Matterbridge select';
    haPlatform.ha.hassLabels.set('matterbridge_select', { label_id: 'matterbridge_select', name: 'Matterbridge select' } as any);
    haPlatform.ha.emit('labels', [{ label_id: 'matterbridge_select', name: 'Matterbridge select' }] as HassLabel[]);
    await wait(100); // Allow async event handling to complete

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    haPlatform.config.splitByLabel = 'Split';

    // await setDebug(true);

    await haPlatform.onStart('Test reason');

    // await setDebug(false);

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${contactEntity.original_name}${db}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${switch2Entity.original_name}${db}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${temperatureEntity.original_name}${db}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Split entity ${CYAN}${unsupportedEntity.entity_id}${db} has unsupported domain ${CYAN}unsupported${db}. Skipping...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Split entity ${CYAN}${nostateEntity.entity_id}${db} state not found. Skipping...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Split entity ${CYAN}${nonameEntity.entity_id}${db} has no valid name. Skipping...`);
    expect(loggerWarnSpy).toHaveBeenCalledWith(
      `Split entity ${CYAN}${duplicatednameEntity.entity_id}${wr} name "${CYAN}${duplicatednameEntity.original_name}${wr}" already exists as a registered device. Please change the name in Home Assistant.`,
    );
    /*
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Split entity ${CYAN}${humidityEntity.entity_id}${nf} name ${CYAN}${humidityEntity.original_name}${nf} doesn't have the label "${CYAN}${haPlatform.config.filterByLabel}${nf}". Skipping...`,
    );
    */

    // Cleanup the test environment
    haPlatform.config.filterByArea = '';
    haPlatform.config.filterByLabel = '';
    haPlatform.ha.hassAreas.clear();
    haPlatform.ha.hassLabels.clear();
  });

  it.each([
    { discardConfigCategory: false, discardDiagnosticCategory: false },
    { discardConfigCategory: true, discardDiagnosticCategory: false },
    { discardConfigCategory: false, discardDiagnosticCategory: true },
    { discardConfigCategory: true, discardDiagnosticCategory: true },
  ])('should discover entities with discardConfigCategory=$discardConfigCategory and discardDiagnosticCategory=$discardDiagnosticCategory', async (filters) => {
    const device = { id: 'category-device', name: 'Category Device', disabled_by: null } as HassDevice;
    const categoryOnlyDevice = { id: 'category-only-device', name: 'Category Only Device', disabled_by: null } as HassDevice;
    const configBatteryDevice = { id: 'config-battery-device', name: 'Config Battery Device', disabled_by: null } as HassDevice;
    haPlatform.ha.hassDevices.set(device.id, device);
    haPlatform.ha.hassDevices.set(categoryOnlyDevice.id, categoryOnlyDevice);
    haPlatform.ha.hassDevices.set(configBatteryDevice.id, configBatteryDevice);
    const entities = [
      { entityId: 'switch.uncategorized', deviceId: device.id, category: null },
      { entityId: 'switch.device_config', deviceId: device.id, category: 'config' },
      { entityId: 'switch.device_diagnostic', deviceId: device.id, category: 'diagnostic' },
      { entityId: 'switch.only_config', deviceId: categoryOnlyDevice.id, category: 'config' },
      { entityId: 'switch.only_diagnostic', deviceId: categoryOnlyDevice.id, category: 'diagnostic' },
      { entityId: 'switch.config_battery_host', deviceId: configBatteryDevice.id, category: null },
      { entityId: 'sensor.config_battery', deviceId: configBatteryDevice.id, category: 'config', deviceClass: 'battery', state: '80' },
      { entityId: 'switch.individual_config', deviceId: null, category: 'config' },
      { entityId: 'switch.split_diagnostic', deviceId: device.id, category: 'diagnostic', split: true },
      { entityId: 'sensor.diagnostic_battery', deviceId: device.id, category: 'diagnostic', deviceClass: 'battery', state: '75' },
      { entityId: 'binary_sensor.diagnostic_low_battery', deviceId: null, category: 'diagnostic', deviceClass: 'battery' },
      { entityId: 'binary_sensor.diagnostic_charging', deviceId: device.id, category: 'diagnostic', deviceClass: 'battery_charging', split: true },
      { entityId: 'sensor.diagnostic_voltage', deviceId: device.id, category: 'diagnostic', deviceClass: 'voltage', state: '3.7' },
    ];
    for (const { entityId, deviceId, category, split, deviceClass, state } of entities) {
      haPlatform.ha.hassEntities.set(entityId, {
        id: entityId,
        entity_id: entityId,
        entity_category: category,
        device_id: deviceId,
        name: entityId,
        labels: split ? ['category_split'] : [],
        disabled_by: null,
        hidden_by: null,
      } as HassEntity);
      haPlatform.ha.hassStates.set(entityId, {
        entity_id: entityId,
        state: state ?? 'off',
        attributes: { friendly_name: entityId, device_class: deviceClass, state_class: 'measurement' },
      } as HassState);
    }

    const { discardConfigCategory, discardDiagnosticCategory, splitByLabel } = haPlatform.config;
    Object.assign(haPlatform.config, filters, { splitByLabel: 'Category Split' });
    haPlatform.ha.hassLabels.set('category_split', { label_id: 'category_split', name: 'Category Split' } as HassLabel);
    try {
      await haPlatform.onStart('Test category filters');

      expect(haPlatform.endpointNames.has('switch.uncategorized')).toBe(true);
      expect(haPlatform.endpointNames.has('switch.device_config')).toBe(!filters.discardConfigCategory);
      expect(haPlatform.endpointNames.has('switch.device_diagnostic')).toBe(!filters.discardDiagnosticCategory);
      expect(haPlatform.matterbridgeDevices.has('switch.individual_config')).toBe(!filters.discardConfigCategory);
      expect(haPlatform.matterbridgeDevices.has('switch.split_diagnostic')).toBe(!filters.discardDiagnosticCategory);
      expect(haPlatform.endpointNames.has('sensor.diagnostic_battery')).toBe(!filters.discardDiagnosticCategory);
      expect(haPlatform.endpointNames.has('sensor.diagnostic_voltage')).toBe(!filters.discardDiagnosticCategory);
      expect(haPlatform.matterbridgeDevices.has('binary_sensor.diagnostic_low_battery')).toBe(!filters.discardDiagnosticCategory);
      expect(haPlatform.matterbridgeDevices.has('binary_sensor.diagnostic_charging')).toBe(!filters.discardDiagnosticCategory);
      const endpoint = haPlatform.matterbridgeDevices.get(device.id);
      expect(endpoint?.hasAttributeServer(PowerSource.id, 'batPercentRemaining')).toBe(!filters.discardDiagnosticCategory);
      expect(haPlatform.matterbridgeDevices.has(categoryOnlyDevice.id)).toBe(!filters.discardConfigCategory || !filters.discardDiagnosticCategory);
      const configBatteryEndpoint = haPlatform.matterbridgeDevices.get(configBatteryDevice.id);
      expect(configBatteryEndpoint).toBeDefined();
      expect(configBatteryEndpoint?.hasAttributeServer(PowerSource.id, 'batPercentRemaining') ?? false).toBe(!filters.discardConfigCategory);
    } finally {
      Object.assign(haPlatform.config, { discardConfigCategory, discardDiagnosticCategory, splitByLabel });
      haPlatform.ha.hassLabels.delete('category_split');
      for (const endpoint of haPlatform.matterbridgeDevices.values()) await haPlatform.unregisterDevice(endpoint);
    }
  });

  it('should register a button device entity', async () => {
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Device with button entity',
      name_by_user: null,
    } as unknown as HassDevice;
    haPlatform.ha.hassDevices.set(device.id, device);
    const entity = {
      id: '0123456789abcdef',
      entity_id: 'button.restart_router',
      device_id: device.id,
      disabled_by: null,
      name: 'Restart router',
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);
    const state = {
      state: 'unknown',
      attributes: { friendly_name: 'Friendly Restart router' },
    } as HassState;
    haPlatform.ha.hassStates.set(entity.entity_id, state);

    // await setDebug(true);
    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Creating endpoint ${CYAN}${entity.entity_id}${db} for device ${idn}${device.name}${rs}${db} id ${CYAN}${device.id}${db}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();
  });

  it('should register a Scene device entity', async () => {
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Device with scene entity',
      name_by_user: null,
    } as unknown as HassDevice;
    haPlatform.ha.hassDevices.set(device.id, device);
    const entity = {
      id: '0123456789abcdef',
      entity_id: 'scene.turn_off_all_lights',
      device_id: device.id,
      disabled_by: null,
      name: 'Turn off all lights',
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);
    const state = {
      state: 'off',
      attributes: { friendly_name: 'Friendly Turn off all lights' },
    } as HassState;
    haPlatform.ha.hassStates.set(entity.entity_id, state);

    // await setDebug(true);
    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Creating endpoint ${CYAN}${entity.entity_id}${db} for device ${idn}${device.name}${rs}${db} id ${CYAN}${device.id}${db}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();
  });

  it('should register a Scene split entity', async () => {
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Device with scene entity',
      name_by_user: null,
    } as unknown as HassDevice;
    haPlatform.ha.hassDevices.set(device.id, device);
    const entity = {
      id: '0123456789abcdef',
      entity_id: 'scene.turn_off_all_lights',
      device_id: device.id,
      disabled_by: null,
      name: 'Turn off all lights',
    } as unknown as HassEntity;
    haPlatform.ha.hassEntities.set(entity.id, entity);
    const state = {
      state: 'off',
      attributes: { friendly_name: 'Friendly Turn off all lights' },
    } as HassState;
    haPlatform.ha.hassStates.set(entity.entity_id, state);

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    entity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';
    haPlatform.config.splitNameStrategy = 'Entity name';

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device for split entity ${idn}${entity.name}${rs}${nf} domain ${CYAN}scene${nf} name ${CYAN}turn_off_all_lights${nf}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${entity.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();
  });

  it('should register a Switch split entity with entity name', async () => {
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Switch with single entity',
      name_by_user: null,
    } as unknown as HassDevice;

    const switchEntity = {
      area_id: null,
      device_id: 'd83398f83188759ed7329e97df00ee7c',
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.single_entity',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Switch single entity',
    } as unknown as HassEntity;

    const switchState = {
      entity_id: switchEntity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch single entity',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(device.id, device);
    haPlatform.ha.hassEntities.set(switchEntity.entity_id, switchEntity);
    haPlatform.ha.hassStates.set(switchState.entity_id, switchState);

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    switchEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';
    haPlatform.config.splitNameStrategy = 'Entity name';

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for split entity ${idn}${switchEntity.original_name}${rs}${nf} domain ${CYAN}switch${nf} name ${CYAN}single_entity${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${switchEntity.original_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();
  });

  it('should not register a Switch split entity with the same name of a registered device', async () => {
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Switch with single entity',
      name_by_user: null,
    } as unknown as HassDevice;

    const switchEntity = {
      area_id: null,
      device_id: 'd83398f83188759ed7329e97df00ee7c',
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.single_entity',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Switch single entity',
    } as unknown as HassEntity;

    const switchState = {
      entity_id: switchEntity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch single entity',
      },
    } as unknown as HassState;

    const serviceDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: 'service',
      id: 'e94409f94299860fe8430f08ef11ff8d',
      labels: [],
      name: 'Service device',
      name_by_user: null,
    } as unknown as HassDevice;

    const splitEntity = {
      area_id: null,
      device_id: 'e94409f94299860fe8430f08ef11ff8d',
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.service_entity',
      has_entity_name: true,
      id: '1c44b448dc94fefe2e21561e1be3c1bd',
      labels: [],
      name: null,
      original_name: 'Switch with single entity',
    } as unknown as HassEntity;

    const splitState = {
      entity_id: splitEntity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch with single entity',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(device.id, device);
    haPlatform.ha.hassEntities.set(switchEntity.entity_id, switchEntity);
    haPlatform.ha.hassStates.set(switchState.entity_id, switchState);
    haPlatform.ha.hassDevices.set(serviceDevice.id, serviceDevice);
    haPlatform.ha.hassEntities.set(splitEntity.entity_id, splitEntity);
    haPlatform.ha.hassStates.set(splitState.entity_id, splitState);

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    splitEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';
    haPlatform.config.splitNameStrategy = 'Entity name';

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(loggerWarnSpy).toHaveBeenCalledWith(
      `Split entity ${CYAN}${splitEntity.entity_id}${wr} name "${CYAN}${splitEntity.original_name}${wr}" already exists as a registered device. Please change the name in Home Assistant.`,
    );
  });

  it('should register a Switch split entity with friendly name', async () => {
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Switch with single entity',
      name_by_user: null,
    } as unknown as HassDevice;

    const switchEntity = {
      area_id: null,
      device_id: 'd83398f83188759ed7329e97df00ee7c',
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.single_entity',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Switch single entity',
    } as unknown as HassEntity;

    const switchState = {
      entity_id: switchEntity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch single entity friendly name',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(device.id, device);
    haPlatform.ha.hassEntities.set(switchEntity.entity_id, switchEntity);
    haPlatform.ha.hassStates.set(switchState.entity_id, switchState);

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    switchEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';
    haPlatform.config.splitNameStrategy = 'Friendly name';

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for split entity ${idn}${switchState.attributes.friendly_name}${rs}${nf} domain ${CYAN}switch${nf} name ${CYAN}single_entity${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${switchState.attributes.friendly_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    haPlatform.config.splitNameStrategy = 'Entity name';
  });

  it('should register a button split entity with friendly name', async () => {
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Device with button entity',
      name_by_user: null,
    } as unknown as HassDevice;

    const buttonEntity = {
      area_id: null,
      device_id: 'd83398f83188759ed7329e97df00ee7c',
      disabled_by: null,
      entity_category: null,
      entity_id: 'button.single_entity',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Button single entity',
    } as unknown as HassEntity;

    const buttonState = {
      entity_id: buttonEntity.entity_id,
      state: 'unknown',
      attributes: {
        friendly_name: 'Button single entity friendly name',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(device.id, device);
    haPlatform.ha.hassEntities.set(buttonEntity.entity_id, buttonEntity);
    haPlatform.ha.hassStates.set(buttonState.entity_id, buttonState);

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    buttonEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';
    haPlatform.config.splitNameStrategy = 'Friendly name';

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for split entity ${idn}${buttonState.attributes.friendly_name}${rs}${nf} domain ${CYAN}button${nf} name ${CYAN}single_entity${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${buttonState.attributes.friendly_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    haPlatform.config.splitNameStrategy = 'Entity name';
  });

  it('should not register a Switch split entity if blacklisted', async () => {
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Switch with single entity blacklisted',
      name_by_user: null,
    } as unknown as HassDevice;

    const switchEntity = {
      area_id: null,
      device_id: 'd83398f83188759ed7329e97df00ee7c',
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.single_entity_blacklisted',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Switch single entity blacklisted',
    } as unknown as HassEntity;

    const switchState = {
      entity_id: switchEntity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch single entity blacklisted',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(device.id, device);
    haPlatform.ha.hassEntities.set(switchEntity.entity_id, switchEntity);
    haPlatform.ha.hassStates.set(switchState.entity_id, switchState);

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    switchEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';
    haPlatform.config.whiteList = [];
    haPlatform.config.blackList = [switchEntity.entity_id];
    haPlatform.config.deviceEntityBlackList = {};

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(matterbridge.addBridgedEndpoint).not.toHaveBeenCalled();

    haPlatform.config.splitByLabel = '';
    haPlatform.config.whiteList = [];
    haPlatform.config.blacklist = [];
    haPlatform.config.deviceEntityBlackList = {};
  });

  it('should not register a Switch split entity if create fails', async () => {
    await setDebug(false);
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Switch with single entity 2',
      name_by_user: null,
    } as unknown as HassDevice;

    const switchEntity = {
      area_id: null,
      device_id: 'd83398f83188759ed7329e97df00ee7c',
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.single_entity_2',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Switch single entity 2',
    } as unknown as HassEntity;

    const switchState = {
      entity_id: switchEntity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch single entity 2',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(device.id, device);
    haPlatform.ha.hassEntities.set(switchEntity.entity_id, switchEntity);
    haPlatform.ha.hassStates.set(switchState.entity_id, switchState);

    // setDebug(true);

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    switchEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';

    vi.spyOn(MutableDevice.prototype, 'create').mockImplementationOnce(() => {
      throw new Error('Jest test');
    });

    await haPlatform.onStart('Test reason');

    // setDebug(false);

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for split entity ${idn}${switchEntity.original_name}${rs}${nf} domain ${CYAN}${switchEntity.entity_id.split('.')[0]}${nf} name ${CYAN}${switchEntity.entity_id.split('.')[1]}${nf}`,
    );
    expect(loggerErrorSpy).toHaveBeenCalledWith(expect.stringContaining(`Failed to register device ${dn}${switchEntity.original_name}${er}: Jest test`));
    expect(matterbridge.addBridgedEndpoint).not.toHaveBeenCalled();
  });

  it('should not register a Sensor unknown split entity', async () => {
    const device = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Sensor with single entity',
      name_by_user: null,
    } as unknown as HassDevice;

    const sensorEntity = {
      area_id: null,
      device_id: 'd83398f83188759ed7329e97df00ee7c',
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.single_entity',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Sensor single entity',
    } as unknown as HassEntity;

    const sensorState = {
      entity_id: sensorEntity.entity_id,
      state: 'unknown',
      attributes: {
        friendly_name: 'Sensor single entity',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(device.id, device);
    haPlatform.ha.hassEntities.set(sensorEntity.entity_id, sensorEntity);
    haPlatform.ha.hassStates.set(sensorState.entity_id, sensorState);

    // setDebug(true);

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    sensorEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';

    await haPlatform.onStart('Test reason');

    // setDebug(false);

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(
      `Creating device for split entity ${idn}${sensorEntity.original_name}${rs}${nf} domain ${CYAN}sensor${nf} name ${CYAN}single_entity${nf}`,
    );
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Removing device ${dn}${sensorEntity.original_name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).not.toHaveBeenCalled();
  });

  it('should register a Switch device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Switch') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }

    const mbdevice = haPlatform.matterbridgeDevices.get(device.id);
    expect(mbdevice).toBeDefined();
    if (!mbdevice) return;
    /*
    const child = mbdevice.getChildEndpointByName('switchswitch_switch');
    expect(child).toBeDefined();
    if (!child) return;
    */
    await executeOnCommand(mbdevice, false);
    await mbdevice.executeCommandHandler('off', {}, 'onOff', {} as any, mbdevice);
  });

  it('should register a Light (on/off) device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Light (on/off)') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Dimmer device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Dimmer') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Light (HS) device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Light (HS)') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Light (XY) device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Light (XY)') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Light (CT) device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Light (CT)') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Light (XY, HS and CT) device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Light (XY, HS and CT)') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Outlet device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Outlet') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Lock device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Lock') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Fan device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Fan') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    const mbDevice = haPlatform.matterbridgeDevices.get('1adb7198570f7bf0662d99618def644e');
    expect(mbDevice).toBeDefined();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`- subscribe: ${CYAN}FanControl${db}:${CYAN}fanMode${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    vi.clearAllMocks();
    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
    const state = {
      entity_id: 'fan.fan_fan',
      state: 'unknownstate',
      last_changed: '',
      last_reported: '',
      last_updated: '',
      attributes: {},
    } as HassState;
    await haPlatform.updateHandler(device.id, 'fan.fan_fan', state, state);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      expect.stringContaining(`Update state ${CYAN}fan${db}:${CYAN}unknownstate${db} not supported for entity fan.fan_fan`),
    );
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(FanControl.id, 'fanMode', expect.anything(), expect.anything());

    /*
    const child = mbDevice?.getChildEndpointByName('fanfan_fan');
    expect(child).toBeDefined();
    */
  });

  it('should register a Thermostat heat_cool device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Thermostat') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    // setDebug(true);
    await haPlatform.onStart('Test reason');

    const mbDevice = haPlatform.matterbridgeDevices.get('3898c5aa5d1c14b05406b7007d8d347f');
    expect(mbDevice).toBeDefined();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`- subscribe: ${CYAN}Thermostat${db}:${CYAN}systemMode${db}`);
    // expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`Subscribed endpoint`));
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    // setDebug(false);
    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Thermostat heat device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Thermostat (Heat)') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    // expect(loggerDebugSpy).toHaveBeenCalledWith(`- subscribe: ${CYAN}Thermostat (Heat)${db}:${CYAN}systemMode${db} check ${CYAN}true${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
  });

  it('should register a Cover device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Cover') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    const mbDevice = haPlatform.matterbridgeDevices.get('b684c54436937eea8bfd0884cf4b4547');
    expect(mbDevice).toBeDefined();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    vi.clearAllMocks();
    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
        // console.error(`Updating state for ${state.entity_id} with value ${debugStringify(state)}`);
      }
    }
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(WindowCovering.id, 'currentPositionLiftPercent100ths', expect.anything(), expect.anything());
  });

  it('should register a Contact device from ha', async () => {
    expect(haPlatform).toBeDefined();

    let device: HassDevice | undefined;
    mockData.devices.forEach((d) => {
      if (d.name === 'Eve door') device = d;
    });
    expect(device).toBeDefined();
    if (!device) return;
    haPlatform.ha.hassDevices.set(device.id, device);
    for (const entity of mockData.entities) if (entity.device_id === device.id) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of mockData.states) if (haPlatform.ha.hassEntities.has(state.entity_id)) haPlatform.ha.hassStates.set(state.entity_id, state);

    await haPlatform.onStart('Test reason');

    const mbDevice = haPlatform.matterbridgeDevices.get('426162cdc13e45802d5a132299630d21');
    // console.error(haPlatform.matterbridgeDevices.keys());
    expect(mbDevice).toBeDefined();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${device.name}${rs}${nf} id ${CYAN}${device.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${device.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Configuring state of entity`));

    vi.clearAllMocks();
    for (const state of mockData.states) {
      if (haPlatform.ha.hassEntities.has(state.entity_id)) {
        await haPlatform.updateHandler(device.id, state.entity_id, state, state);
      }
    }
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`${db}Received update event from Home Assistant device`));
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', expect.anything(), expect.anything());
  });

  it('should register a switch device from ha', async () => {
    expect(haPlatform).toBeDefined();

    haPlatform.ha.hassDevices.set(switchDevice.id, switchDevice as unknown as HassDevice);
    haPlatform.ha.hassEntities.set(switchDeviceEntity.entity_id, switchDeviceEntity as unknown as HassEntity);
    haPlatform.ha.hassStates.set(switchDeviceEntityState.entity_id, switchDeviceEntityState as unknown as HassState);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${switchDevice.name}${rs}${nf} id ${CYAN}${switchDevice.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${switchDevice.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();
  });

  it('should not register a switch device from ha without states', async () => {
    expect(haPlatform).toBeDefined();

    haPlatform.ha.hassDevices.set(switchDevice.id, switchDevice as unknown as HassDevice);
    haPlatform.ha.hassEntities.set(switchDeviceEntity.entity_id, switchDeviceEntity as unknown as HassEntity);
    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    // expect(loggerDebugSpy).toHaveBeenCalledWith(`Lookup device ${CYAN}${switchDevice.name}${db} entity ${CYAN}${switchDeviceEntity.entity_id}${db}: state not found`);
    expect(loggerDebugSpy).not.toHaveBeenCalledWith(`Registering device ${dn}${switchDevice.name}${db}...`);
  });

  it('should register a thermo auto device from ha', async () => {
    expect(haPlatform).toBeDefined();

    haPlatform.ha.hassDevices.set(autoDevice.id, autoDevice as unknown as HassDevice);
    haPlatform.ha.hassEntities.set(autoDeviceEntity.entity_id, autoDeviceEntity as unknown as HassEntity);
    haPlatform.ha.hassStates.set(autoDeviceEntityState.entity_id, autoDeviceEntityState as unknown as HassState);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${autoDevice.name}${rs}${nf} id ${CYAN}${autoDevice.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${autoDevice.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();
  });

  it('should register a thermo heat device from ha', async () => {
    expect(haPlatform).toBeDefined();

    haPlatform.ha.hassDevices.set(heatDevice.id, heatDevice as unknown as HassDevice);
    haPlatform.ha.hassEntities.set(heatDeviceEntity.entity_id, heatDeviceEntity as unknown as HassEntity);
    haPlatform.ha.hassStates.set(heatDeviceEntityState.entity_id, heatDeviceEntityState as unknown as HassState);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${heatDevice.name}${rs}${nf} id ${CYAN}${heatDevice.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${heatDevice.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();
  });

  it('should register a thermo cool device from ha', async () => {
    expect(haPlatform).toBeDefined();

    haPlatform.ha.hassDevices.set(coolDevice.id, coolDevice as unknown as HassDevice);
    haPlatform.ha.hassEntities.set(coolDeviceEntity.entity_id, coolDeviceEntity as unknown as HassEntity);
    haPlatform.ha.hassStates.set(coolDeviceEntityState.entity_id, coolDeviceEntityState as unknown as HassState);

    await haPlatform.onStart('Test reason');

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${coolDevice.name}${rs}${nf} id ${CYAN}${coolDevice.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${coolDevice.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();
  });

  it('should register a contact sensor device from ha', async () => {
    expect(haPlatform).toBeDefined();

    haPlatform.ha.hassDevices.set(contactSensorDevice.id, contactSensorDevice as unknown as HassDevice);
    haPlatform.ha.hassEntities.set(contactSensorEntity.entity_id, contactSensorEntity as unknown as HassEntity);
    haPlatform.ha.hassStates.set(contactSensorEntityState.entity_id, contactSensorEntityState as unknown as HassState);

    await haPlatform.onStart('Test reason');

    const mbDevice = haPlatform.matterbridgeDevices.get('38ff72694f19502223744fbb8bfcdef9');
    expect(mbDevice).toBeDefined();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${contactSensorDevice.name}${rs}${nf} id ${CYAN}${contactSensorDevice.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${contactSensorDevice.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    contactSensorEntityState.state = 'off';
    await haPlatform.updateHandler(contactSensorDevice.id, contactSensorEntity.entity_id, contactSensorEntityState as HassState, contactSensorEntityState as HassState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', true, expect.anything());

    vi.clearAllMocks();
    contactSensorEntityState.state = 'on';
    await haPlatform.updateHandler(contactSensorDevice.id, contactSensorEntity.entity_id, contactSensorEntityState as HassState, contactSensorEntityState as HassState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything());

    vi.clearAllMocks();
    const oldState = { ...contactSensorEntityState };
    contactSensorEntityState.state = 'unavailable';
    await haPlatform.updateHandler(contactSensorDevice.id, contactSensorEntity.entity_id, oldState as HassState, contactSensorEntityState as HassState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(BridgedDeviceBasicInformation, 'reachable', false, expect.anything());
    expect(haPlatform.stateCache.get(contactSensorEntity.entity_id)).toBeDefined();

    vi.clearAllMocks();
    await haPlatform.updateHandler(
      contactSensorDevice.id,
      contactSensorEntity.entity_id,
      { ...contactSensorEntityState, state: 'unavailable' } as HassState,
      { ...contactSensorEntityState, state: 'unavailable' } as HassState,
    );
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(BridgedDeviceBasicInformation, 'reachable', false, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(
      contactSensorDevice.id,
      contactSensorEntity.entity_id,
      { ...contactSensorEntityState, state: 'off' } as HassState,
      { ...contactSensorEntityState, state: 'unavailable' } as HassState,
    );
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(BridgedDeviceBasicInformation, 'reachable', false, expect.anything());

    vi.clearAllMocks();
    oldState.state = 'unavailable';
    contactSensorEntityState.state = 'off';
    await haPlatform.updateHandler(contactSensorDevice.id, contactSensorEntity.entity_id, oldState as HassState, contactSensorEntityState as HassState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(BridgedDeviceBasicInformation, 'reachable', true, expect.anything());
    expect(haPlatform.stateCache.get(contactSensorEntity.entity_id)).toBeUndefined();

    vi.clearAllMocks();
    contactSensorEntityState.attributes.device_class = 'cold';
    await haPlatform.updateHandler(contactSensorDevice.id, contactSensorEntity.entity_id, contactSensorEntityState as HassState, contactSensorEntityState as HassState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything());

    vi.clearAllMocks();
    contactSensorEntityState.attributes.device_class = 'moisture';
    await haPlatform.updateHandler(contactSensorDevice.id, contactSensorEntity.entity_id, contactSensorEntityState as HassState, contactSensorEntityState as HassState);
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything());
  });

  it('should register a motion sensor device from ha', async () => {
    expect(haPlatform).toBeDefined();

    haPlatform.ha.hassDevices.set(motionSensorDevice.id, motionSensorDevice as unknown as HassDevice);
    haPlatform.ha.hassEntities.set(motionSensorOccupancyEntity.entity_id, motionSensorOccupancyEntity as unknown as HassEntity);
    haPlatform.ha.hassEntities.set(motionSensorIlluminanceEntity.entity_id, motionSensorIlluminanceEntity as unknown as HassEntity);
    haPlatform.ha.hassStates.set(motionSensorOccupancyEntityState.entity_id, motionSensorOccupancyEntityState as unknown as HassState);
    haPlatform.ha.hassStates.set(motionSensorIlluminanceEntityState.entity_id, motionSensorIlluminanceEntityState as unknown as HassState);

    await haPlatform.onStart('Test reason');

    const mbDevice = haPlatform.matterbridgeDevices.get('38fc72694c39502223744fbb8bfcdef0');
    expect(mbDevice).toBeDefined();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${motionSensorDevice.name}${rs}${nf} id ${CYAN}${motionSensorDevice.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${motionSensorDevice.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    motionSensorOccupancyEntityState.state = 'off';
    await haPlatform.updateHandler(
      motionSensorDevice.id,
      motionSensorOccupancyEntity.entity_id,
      motionSensorOccupancyEntityState as unknown as HassState,
      motionSensorOccupancyEntityState as unknown as HassState,
    );
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(OccupancySensing.id, 'occupancy', { occupied: false }, expect.anything());
    motionSensorIlluminanceEntityState.state = '2500';
    await haPlatform.updateHandler(
      motionSensorDevice.id,
      motionSensorIlluminanceEntity.entity_id,
      motionSensorIlluminanceEntityState as unknown as HassState,
      motionSensorIlluminanceEntityState as unknown as HassState,
    );
    expect(setAttributeMatterbridgeEndpointSpy).toHaveBeenCalledWith(IlluminanceMeasurement.id, 'measuredValue', 33979, expect.anything());
    (motionSensorIlluminanceEntityState.state as any) = 'unknownstate';
    await haPlatform.updateHandler(
      motionSensorDevice.id,
      motionSensorOccupancyEntity.entity_id,
      motionSensorIlluminanceEntityState as unknown as HassState,
      motionSensorIlluminanceEntityState as unknown as HassState,
    );
    (motionSensorIlluminanceEntityState.attributes.device_class as any) = 'unknownclass';
    await haPlatform.updateHandler(
      motionSensorDevice.id,
      motionSensorIlluminanceEntity.entity_id,
      motionSensorIlluminanceEntityState as unknown as HassState,
      motionSensorIlluminanceEntityState as unknown as HassState,
    );
  });

  it('should register a button device from ha', async () => {
    expect(haPlatform).toBeDefined();

    haPlatform.ha.hassDevices.set(buttonDevice.id, buttonDevice as unknown as HassDevice);
    haPlatform.ha.hassEntities.set(buttonEntity.entity_id, buttonEntity as unknown as HassEntity);
    haPlatform.ha.hassStates.set(buttonEntityState.entity_id, buttonEntityState as unknown as HassState);

    await haPlatform.onStart('Test reason');

    const mbDevice = haPlatform.matterbridgeDevices.get(buttonDevice.id);
    expect(mbDevice).toBeDefined();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${buttonDevice.name}${rs}${nf} id ${CYAN}${buttonDevice.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Registering device ${dn}${buttonDevice.name}${db}...`);
    expect(matterbridge.addBridgedEndpoint).toHaveBeenCalled();

    buttonEntityState.attributes.event_type = 'single';
    await haPlatform.updateHandler(buttonDevice.id, buttonEntity.entity_id, buttonEntityState as unknown as HassState, buttonEntityState as unknown as HassState);
    expect(triggerSwitchEventMatterbridgeEndpointSpy).toHaveBeenCalledWith('Single', expect.anything());

    buttonEntityState.attributes.event_type = 'double';
    await haPlatform.updateHandler(buttonDevice.id, buttonEntity.entity_id, buttonEntityState as unknown as HassState, buttonEntityState as unknown as HassState);
    expect(triggerSwitchEventMatterbridgeEndpointSpy).toHaveBeenCalledWith('Double', expect.anything());

    buttonEntityState.attributes.event_type = 'long';
    await haPlatform.updateHandler(buttonDevice.id, buttonEntity.entity_id, buttonEntityState as unknown as HassState, buttonEntityState as unknown as HassState);
    expect(triggerSwitchEventMatterbridgeEndpointSpy).toHaveBeenCalledWith('Long', expect.anything());

    vi.clearAllMocks();
    buttonEntityState.attributes.event_type = 'unsupported';
    await haPlatform.updateHandler(buttonDevice.id, buttonEntity.entity_id, buttonEntityState as unknown as HassState, buttonEntityState as unknown as HassState);
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`not supported for entity`));
    expect(triggerSwitchEventMatterbridgeEndpointSpy).not.toHaveBeenCalled();
  });

  it('should call onConfigure', async () => {
    haPlatform.ha.hassEntities.set(switchDeviceEntity.entity_id, switchDeviceEntity as unknown as HassEntity);
    haPlatform.ha.hassEntities.set(contactSensorEntity.entity_id, contactSensorEntity as unknown as HassEntity);
    haPlatform.ha.hassEntities.set(motionSensorOccupancyEntity.entity_id, motionSensorOccupancyEntity as unknown as HassEntity);
    haPlatform.ha.hassStates.set(switchDeviceEntityState.entity_id, switchDeviceEntityState as unknown as HassState);
    haPlatform.ha.hassStates.set(contactSensorEntityState.entity_id, contactSensorEntityState as unknown as HassState);
    haPlatform.ha.hassStates.set(motionSensorOccupancyEntityState.entity_id, motionSensorOccupancyEntityState as unknown as HassState);

    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Configuring platform ${mockConfig.name}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Platform ${mockConfig.name} configured successfully`);
    expect(loggerDebugSpy).not.toHaveBeenCalledWith(expect.stringContaining(`Configuring state`));
  });

  it('should call onConfigure and throw an error', async () => {
    vi.spyOn(HomeAssistantPlatform.prototype, 'updateHandler').mockImplementationOnce(() => {
      throw new Error('Test error');
    });
    haPlatform.ha.hassEntities.set(switchDeviceEntity.entity_id, switchDeviceEntity as unknown as HassEntity);
    haPlatform.ha.hassEntities.set(contactSensorEntity.entity_id, contactSensorEntity as unknown as HassEntity);
    haPlatform.ha.hassEntities.set(motionSensorOccupancyEntity.entity_id, motionSensorOccupancyEntity as unknown as HassEntity);
    haPlatform.ha.hassStates.set(switchDeviceEntityState.entity_id, switchDeviceEntityState as unknown as HassState);
    haPlatform.ha.hassStates.set(contactSensorEntityState.entity_id, contactSensorEntityState as unknown as HassState);
    haPlatform.ha.hassStates.set(motionSensorOccupancyEntityState.entity_id, motionSensorOccupancyEntityState as unknown as HassState);
    haPlatform.endpointNames.set(switchDeviceEntity.entity_id, switchDeviceEntity.entity_id);
    haPlatform.endpointNames.set(contactSensorEntity.entity_id, contactSensorEntity.entity_id);
    haPlatform.endpointNames.set(motionSensorOccupancyEntity.entity_id, motionSensorOccupancyEntity.entity_id);
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Configuring platform ${mockConfig.name}...`);
    expect(loggerErrorSpy).toHaveBeenCalledWith(`Error configuring platform ${idn}${mockConfig.name}${rs}${er}: Test error`);
  });

  it('should call onChangeLoggerLevel and log a partial message', async () => {
    await haPlatform.onChangeLoggerLevel(LogLevel.DEBUG);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Changing logger level of platform ${mockConfig.name} to ${LogLevel.DEBUG}...`);
    expect(haPlatform.log.logLevel).toBe(LogLevel.DEBUG);
    expect(haPlatform.ha.log.logLevel).toBe(LogLevel.DEBUG);
    expect(haPlatform.stateCache.log.logLevel).toBe(LogLevel.DEBUG);
  });

  it('should call onShutdown with reason', async () => {
    await haPlatform.onShutdown('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Shutting down platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Home Assistant connection closed`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Saving cached states to storage...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Cleared all cached states from memory`);
    expect(matterbridge.removeAllBridgedEndpoints).not.toHaveBeenCalled();
  });

  it('should call onShutdown with reason and log error', async () => {
    closeSpy.mockImplementationOnce(() => {
      throw new Error('Test reason');
    });

    await haPlatform.onShutdown('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Shutting down platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerErrorSpy).toHaveBeenCalledWith(`Error closing Home Assistant connection: Test reason`);
    expect(matterbridge.removeAllBridgedEndpoints).not.toHaveBeenCalled();
  });

  it('should call onShutdown and unregister', async () => {
    mockConfig.unregisterOnShutdown = true;
    await haPlatform.onShutdown();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Shutting down platform ${mockConfig.name} with reason: no reason provided...`);
    expect(matterbridge.removeAllBridgedEndpoints).toHaveBeenCalled();
  });
});

const switchDevice = {
  area_id: null,
  configuration_url: null,
  config_entries: ['01J6J7D7EADB8KNX8XBDYDNB1B'],
  connections: [],
  created_at: 1725044472.632472,
  disabled_by: null,
  entry_type: null,
  hw_version: '1.0.0',
  id: 'd80898f83188759ed7329e97df00ee6a',
  identifiers: [
    ['matter', 'deviceid_CAD2FA0F285B2850-000000000000001C-230'],
    ['matter', 'deviceid_CAD2FA0F285B2850-000000000000001F-2'],
    ['matter', 'serial_0x23452164'],
  ],
  labels: [],
  manufacturer: 'Luligu',
  model: 'Matterbridge Switch',
  model_id: null,
  modified_at: 1726500210.074452,
  name_by_user: null,
  name: 'Switch mock',
  primary_config_entry: '01J6J7D7EADB8KNX8XBDYDNB1B',
  serial_number: '0x23452164',
  sw_version: '1.0.0',
  via_device_id: '09f9d3f59a339f12b621d15dce10bf4f',
};

const switchDeviceEntity = {
  area_id: null,
  categories: {},
  config_entry_id: '01J6J7D7EADB8KNX8XBDYDNB1B',
  created_at: 1726500210.089665,
  device_id: 'd80898f83188759ed7329e97df00ee6a',
  disabled_by: null,
  entity_category: null,
  entity_id: 'switch.switch_switch_2',
  has_entity_name: true,
  hidden_by: null,
  icon: null,
  id: '0b25a337cb83edefb1d310450ad2b0aa',
  labels: [],
  modified_at: 1726500210.093338,
  name: null,
  options: { conversation: { should_expose: true } },
  original_name: 'Switch',
  platform: 'matter',
  translation_key: 'switch',
  unique_id: 'CAD2FA0F285B2850-000000000000001F-2-2-MatterSwitch-6-0',
};

const switchDeviceEntityState = {
  entity_id: 'switch.switch_switch_2',
  state: 'on',
  attributes: { device_class: 'outlet', friendly_name: 'Switch Switch' },
  last_changed: '2024-09-18T18:09:20.344470+00:00',
  last_reported: '2024-09-18T18:09:20.344470+00:00',
  last_updated: '2024-09-18T18:09:20.344470+00:00',
  context: { id: '01J83564ER52RJF78N4S96YHG8', parent_id: null, user_id: null },
};

const autoDevice = {
  area_id: null,
  id: 'd80898f83188759ed7329e97df00ee6f',
  disabled_by: null,
  labels: [],
  manufacturer: 'Luligu',
  model: 'Matterbridge Switch',
  model_id: null,
  name_by_user: null,
  name: 'Thermo auto',
  serial_number: '0x23452164',
};

const autoDeviceEntity = {
  area_id: null,
  disabled_by: null,
  device_id: 'd80898f83188759ed7329e97df00ee6f',
  entity_id: 'climate.thermo-auto',
  id: '0b25a337cb83edefb1d310450ad2b0aa',
  name: null,
};

const autoDeviceEntityState = {
  entity_id: 'climate.thermo-auto',
  state: 'heat',
  attributes: {
    hvac_modes: ['off', 'heat', 'cool', 'auto'],
    min_temp: 7,
    max_temp: 50,
    current_temperature: 19,
    temperature: 20,
    target_temp_high: null,
    target_temp_low: null,
    friendly_name: 'Thermostat',
  },
};

const heatDevice = {
  area_id: null,
  id: 'd80898f83188759ed7329e97df00ee6a',
  disabled_by: null,
  labels: [],
  manufacturer: 'Luligu',
  model: 'Matterbridge Switch',
  model_id: null,
  name_by_user: null,
  name: 'Thermo heat',
  serial_number: '0x23452164',
};

const heatDeviceEntity = {
  area_id: null,
  disabled_by: null,
  device_id: 'd80898f83188759ed7329e97df00ee6a',
  entity_id: 'climate.thermo',
  id: '0b25a337cb83edefb1d310450ad2b0aa',
  name: null,
};

const heatDeviceEntityState = {
  entity_id: 'climate.thermo',
  state: 'heat',
  attributes: {
    hvac_modes: ['off', 'heat'],
    min_temp: 7,
    max_temp: 50,
    current_temperature: 19,
    temperature: 20,
    target_temp_high: null,
    target_temp_low: null,
    friendly_name: 'Thermostat',
  },
};

const coolDevice = {
  area_id: null,
  id: 'd80898f83188759ed7329e97df00ee6a',
  disabled_by: null,
  labels: [],
  manufacturer: 'Luligu',
  model: 'Matterbridge Switch',
  model_id: null,
  name_by_user: null,
  name: 'Thermo cool',
  serial_number: '0x23452164',
};

const coolDeviceEntity = {
  area_id: null,
  disabled_by: null,
  device_id: 'd80898f83188759ed7329e97df00ee6a',
  entity_id: 'climate.thermo',
  id: '0b25a337cb83edefb1d310450ad2b0aa',
  name: null,
};

const coolDeviceEntityState = {
  entity_id: 'climate.thermo',
  state: 'cool',
  attributes: {
    hvac_modes: ['off', 'cool'],
    min_temp: 7,
    max_temp: 50,
    current_temperature: 19,
    temperature: 20,
    target_temp_high: null,
    target_temp_low: null,
    friendly_name: 'Thermostat',
  },
};

const contactSensorDevice = {
  area_id: null,
  disabled_by: null,
  hw_version: '1.0.0',
  id: '38ff72694f19502223744fbb8bfcdef9',
  labels: [],
  manufacturer: 'Eve Systems',
  model: 'Eve door',
  model_id: null,
  name_by_user: null,
  name: 'Eve door contact',
  serial_number: '0x85483499',
  sw_version: '3.2.1',
};
const contactSensorEntity = {
  area_id: null,
  disabled_by: null,
  device_id: contactSensorDevice.id,
  entity_category: null,
  entity_id: 'binary_sensor.eve_door_contact',
  has_entity_name: true,
  icon: null,
  id: '767f48a9d7986368765fd272711eb8e7',
  labels: [],
  name: null,
  original_name: 'Door',
  platform: 'matter',
};
const contactSensorEntityState = {
  entity_id: contactSensorEntity.entity_id,
  state: 'on',
  attributes: {
    device_class: 'door',
    friendly_name: 'Eve door contact',
  },
  last_changed: '2025-05-29T11:40:02.628762+00:00',
  last_reported: '2025-05-29T11:40:02.628762+00:00',
  last_updated: '2025-05-29T11:40:02.628762+00:00',
};

const motionSensorDevice = {
  area_id: null,
  hw_version: '1.0.0',
  disabled_by: null,
  id: '38fc72694c39502223744fbb8bfcdef0',
  labels: [],
  manufacturer: 'Eve Systems',
  model: 'Eve motion',
  model_id: null,
  name_by_user: null,
  name: 'Eve motion occupancy illuminance',
  serial_number: '0x85483499',
  sw_version: '3.2.1',
};
const motionSensorOccupancyEntity = {
  area_id: null,
  device_id: motionSensorDevice.id,
  disabled_by: null,
  entity_category: null,
  entity_id: 'binary_sensor.eve_motion_occupancy_x',
  has_entity_name: true,
  icon: null,
  id: '767f48a9d7986368765fd272711eb8e5',
  labels: [],
  name: null,
  original_name: 'Occupancy',
  platform: 'matter',
};
const motionSensorOccupancyEntityState = {
  entity_id: motionSensorOccupancyEntity.entity_id,
  state: 'on',
  attributes: {
    device_class: 'occupancy',
    friendly_name: 'Eve motion Occupancy',
  },
  last_changed: '2025-05-29T11:40:02.628762+00:00',
  last_reported: '2025-05-29T11:40:02.628762+00:00',
  last_updated: '2025-05-29T11:40:02.628762+00:00',
};
const motionSensorIlluminanceEntity = {
  area_id: null,
  device_id: motionSensorDevice.id,
  disabled_by: null,
  entity_category: null,
  entity_id: 'sensor.eve_motion_illuminance_x',
  has_entity_name: true,
  icon: null,
  id: '767f48a9d79863687621d272711eb8e9',
  labels: [],
  name: null,
  original_name: 'Illuminance',
  platform: 'matter',
};
const motionSensorIlluminanceEntityState = {
  entity_id: motionSensorIlluminanceEntity.entity_id,
  state: '480.5',
  attributes: {
    state_class: 'measurement',
    device_class: 'illuminance',
    friendly_name: 'Eve motion Illuminance',
  },
  last_changed: '2025-05-29T11:40:02.628762+00:00',
  last_reported: '2025-05-29T11:40:02.628762+00:00',
  last_updated: '2025-05-29T11:40:02.628762+00:00',
};
const buttonDevice = {
  area_id: null,
  disabled_by: null,
  hw_version: '1.0.0',
  id: '38fc72694c39502223744fbb8bfcdef0',
  labels: [],
  manufacturer: 'Shelly button',
  model: 'Shelly button',
  model_id: null,
  name_by_user: null,
  name: 'Shelly button',
  serial_number: '0x85483499',
  sw_version: '3.2.1',
};
const buttonEntity = {
  area_id: null,
  device_id: buttonDevice.id,
  disabled_by: null,
  entity_category: null,
  entity_id: 'event.shelly_button',
  has_entity_name: true,
  icon: null,
  id: '767f48a9d7986368765fd272711eb8e5',
  labels: [],
  name: null,
  original_name: 'Button',
};
const buttonEntityState = {
  entity_id: buttonEntity.entity_id,
  state: 'unknown',
  attributes: {
    event_types: ['single', 'double', 'long'],
    event_type: 'single',
    device_class: 'button',
    friendly_name: 'Shelly button',
  },
  last_changed: '2025-05-29T11:40:02.628762+00:00',
  last_reported: '2025-05-29T11:40:02.628762+00:00',
  last_updated: '2025-05-29T11:40:02.628762+00:00',
};
