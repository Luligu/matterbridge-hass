/**
 * @file vitest/mutableDevice.test.ts
 * @description This file contains the tests for the class MutableDevice.
 * @author Luca Liguori
 */

const NAME = 'MutableDevice';
const MATTER_PORT = 6300;
const MATTER_CREATE_ONLY = true;

import {
  basicVideoPlayer,
  bridgedNode,
  colorDimmerSwitch,
  colorTemperatureLight,
  contactSensor,
  dimmableLight,
  dimmablePlugInUnit,
  dimmerSwitch,
  electricalSensor,
  extendedColorLight,
  fan,
  genericSwitch,
  humiditySensor,
  invokeSubscribeHandler,
  MatterbridgeEndpoint,
  onOffLight,
  onOffLightSwitch,
  onOffPlugInUnit,
  optionsFor,
  powerSource,
  pressureSensor,
  roboticVacuumCleaner,
  smokeCoAlarm,
  temperatureSensor,
  thermostat,
  waterValve,
  windowCovering,
} from 'matterbridge';
import { AnsiLogger, LogLevel, TimestampFormat } from 'matterbridge/logger';
import { UINT16_MAX, UINT32_MAX } from 'matterbridge/matter';
import { BridgedDeviceBasicInformationServer, LevelControlServer, OnOffServer } from 'matterbridge/matter/behaviors';
import {
  BridgedDeviceBasicInformation,
  ColorControl,
  Descriptor,
  FanControl,
  FixedLabel,
  Groups,
  Identify,
  LevelControl,
  OnOff,
  PowerSource,
  PressureMeasurement,
  RelativeHumidityMeasurement,
  SmokeCoAlarm,
  TemperatureMeasurement,
  ValveConfigurationAndControl,
  WindowCovering,
} from 'matterbridge/matter/clusters';
import { Namespace } from 'matterbridge/matter/types';
import {
  HOMEDIR,
  addDevice,
  aggregator,
  createServerNode,
  createTestEnvironment,
  destroyTestEnvironment,
  flushServerNode,
  setDebug,
  setupTest,
  startServerNode,
  stopServerNode,
} from 'matterbridge/test-utils/vitest';

import { MutableDevice } from '../src/mutableDevice.js';

const subscribeAttributeMatterbridgeEndpointSpy = vi.spyOn(MatterbridgeEndpoint.prototype, 'subscribeAttribute');

// The light and plug-in unit device types require the Lighting feature of OnOff (Matter 1.6.1)
const OnOffLightingServer = OnOffServer.with(OnOff.Feature.Lighting);

// Setup the test environment
await setupTest(NAME, false);

describe('MutableDevice', () => {
  let device: MatterbridgeEndpoint;

  const mockMatterbridge = {
    matterbridgeDirectory: HOMEDIR + '/.matterbridge',
    matterbridgePluginDirectory: HOMEDIR + '/Matterbridge',
    systemInformation: {
      ipv4Address: undefined,
      ipv6Address: undefined,
      osRelease: 'xx.xx.xx.xx.xx.xx',
      nodeVersion: '22.1.10',
    },
    matterbridgeVersion: '3.4.0',
    log: new AnsiLogger({ logName: 'Matterbridge', logTimestampFormat: TimestampFormat.TIME_MILLIS, logLevel: LogLevel.DEBUG }),
    addBridgedEndpoint: vi.fn(async (pluginName: string, device: MatterbridgeEndpoint) => {}),
    removeBridgedEndpoint: vi.fn(async (pluginName: string, device: MatterbridgeEndpoint) => {}),
    removeAllBridgedEndpoints: vi.fn(async (pluginName: string) => {}),
    addVirtualEndpoint: vi.fn(async (pluginName: string, name: string, type: 'light' | 'outlet' | 'switch' | 'mounted_switch', callback: () => Promise<void>) => {}),
  } as any;

  beforeAll(async () => {
    // Setup the Matter test environment
    await createTestEnvironment();
    // Create the server node and aggregator
    await createServerNode(MATTER_PORT);
    // Start the server node if not in create-only mode
    if (!MATTER_CREATE_ONLY) await startServerNode();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await setDebug(false);
  });

  afterAll(async () => {
    // Stop or flush the server node depending on the create-only mode
    if (MATTER_CREATE_ONLY) await flushServerNode();
    else await stopServerNode();
    // Destroy the Matter test environment
    await destroyTestEnvironment();

    // Restore all mocks
    vi.restoreAllMocks();

    // logKeepAlives(mockMatterbridge.log);
  });

  it('should initialize with an empty mutableDevice', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device');
    expect(mutableDevice).toBeInstanceOf(MutableDevice);
    expect((mutableDevice as any).matterbridge).toBe(mockMatterbridge);
    expect(mutableDevice.name()).toBe('Test Device');
    expect(mutableDevice.size()).toBe(1);
    expect((mutableDevice as any).composedType).toBeUndefined();
    expect((mutableDevice as any).configUrl).toBeUndefined();

    mutableDevice.setComposedType('Hass Device');
    expect((mutableDevice as any).composedType).toBe('Hass Device');

    mutableDevice.setConfigUrl('http://example.com/config');
    expect((mutableDevice as any).configUrl).toBe('http://example.com/config');

    mutableDevice.setLogLevel(LogLevel.NONE);
    expect((mutableDevice as any).log.logLevel).toBe(LogLevel.NONE);

    mutableDevice.destroy();
  });

  it('should throw error', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device throw error');
    expect(mutableDevice).toBeInstanceOf(MutableDevice);
    expect(() => mutableDevice.get('none')).toThrow();
    expect(() => mutableDevice.getEndpoint()).toThrow();
    mutableDevice.addDeviceTypes('', bridgedNode);
    expect(mutableDevice.has('')).toBeTruthy();
    mutableDevice.addDeviceTypes('child1', onOffLightSwitch, dimmerSwitch, colorDimmerSwitch);
    expect(mutableDevice.has('child1')).toBeTruthy();
    expect(mutableDevice.setFriendlyName('child1', 'Child')).toBe(mutableDevice);
    expect(() => (mutableDevice as any).createChildEndpoints()).toThrow();
    expect(() => (mutableDevice as any).createClusters('')).toThrow();
    device = (mutableDevice as any).createMainEndpoint();
    expect(mutableDevice.getEndpoint()).toBeDefined();
    mutableDevice.addDeviceTypes('one', temperatureSensor);
    mutableDevice.addDeviceTypes('two', temperatureSensor);
    mutableDevice.addTagLists('two', {
      mfgCode: null,
      namespaceId: Namespace.CommonClosure,
      tag: 1,
      label: 'Test',
    });
    expect(() => (mutableDevice as any).createClusters('two')).toThrow();

    (mutableDevice as any).createClusters(''); // Attach the collected clusters as create() does
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should create a mutableDevice', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device mutableDevice');
    expect(mutableDevice).toBeInstanceOf(MutableDevice);
    expect((mutableDevice as any).matterbridge).toBe(mockMatterbridge);
    expect(mutableDevice.name()).toBe('Test Device mutableDevice');
    mutableDevice.addDeviceTypes('', bridgedNode);
    device = mutableDevice.create();
    expect(device).toBeDefined();
    expect(device).toBeInstanceOf(MatterbridgeEndpoint);
    mutableDevice.logMutableDevice();

    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should add a BridgedDeviceBasicInformation', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device BridgedDeviceBasicInformation');
    mutableDevice.addDeviceTypes('', bridgedNode);
    device = (mutableDevice as any).createMainEndpoint();
    mutableDevice.addBridgedDeviceBasicInformationClusterServer();

    expect(mutableDevice.has('')).toBeTruthy();
    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().tagList).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs[0].id).toBe(BridgedDeviceBasicInformation.id);
    expect(mutableDevice.get().clusterServersObjs[0].type).toBe(BridgedDeviceBasicInformationServer);
    expect(mutableDevice.get().clusterServersObjs[0].options).toHaveProperty('uniqueId');
    mutableDevice.logMutableDevice();

    (mutableDevice as any).createClusters(''); // Attach the collected clusters as create() does
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should add a BridgedDeviceBasicInformation with a multibyte name', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, '버튼 - 작은방 (버튼-작은방)123');
    mutableDevice.addDeviceTypes('', bridgedNode);
    device = (mutableDevice as any).createMainEndpoint();
    mutableDevice.addBridgedDeviceBasicInformationClusterServer();

    expect(mutableDevice.get().clusterServersObjs[0].options).toHaveProperty('nodeLabel', '버튼 - 작은방 (버튼-작');
    (mutableDevice as any).createClusters('');
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should add a BridgedDeviceBasicInformation with software and hardware', async () => {
    const mutableDevice = new MutableDevice(
      mockMatterbridge,
      'Test Device BridgedDeviceBasicInformationWithSoftwareAndHardware',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      123,
      'v1.2.3',
      456,
      'v4.5.6',
    );
    mutableDevice.addDeviceTypes('', bridgedNode);
    device = (mutableDevice as any).createMainEndpoint();
    mutableDevice.addBridgedDeviceBasicInformationClusterServer();

    expect(mutableDevice.has('')).toBeTruthy();
    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().tagList).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs[0].id).toBe(BridgedDeviceBasicInformation.id);
    expect(mutableDevice.get().clusterServersObjs[0].type).toBe(BridgedDeviceBasicInformationServer);
    expect(mutableDevice.get().clusterServersObjs[0].options).toHaveProperty('uniqueId');
    mutableDevice.logMutableDevice();

    (mutableDevice as any).createClusters(''); // Attach the collected clusters as create() does
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should add a BridgedDeviceBasicInformation with invalid software and hardware', async () => {
    const mutableDevice = new MutableDevice(
      mockMatterbridge,
      'Test Device BridgedDeviceBasicInformationWithInvalidSoftwareAndHardware',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      UINT32_MAX + 1,
      1 as any,
      UINT16_MAX + 1,
      1 as any,
    );
    mutableDevice.addDeviceTypes('', bridgedNode);
    device = (mutableDevice as any).createMainEndpoint();
    mutableDevice.addBridgedDeviceBasicInformationClusterServer();

    expect(mutableDevice.has('')).toBeTruthy();
    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().tagList).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs[0].id).toBe(BridgedDeviceBasicInformation.id);
    expect(mutableDevice.get().clusterServersObjs[0].type).toBe(BridgedDeviceBasicInformationServer);
    expect(mutableDevice.get().clusterServersObjs[0].options).toHaveProperty('uniqueId');
    mutableDevice.logMutableDevice();

    (mutableDevice as any).createClusters(''); // Attach the collected clusters as create() does
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should add a tagList', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device tagList');
    mutableDevice.addTagLists('', {
      mfgCode: null,
      namespaceId: Namespace.CommonClosure,
      tag: 1,
      label: 'Test',
    });

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().tagList).toHaveLength(1);
    mutableDevice.logMutableDevice();

    mutableDevice.destroy();
  });

  it('should add a device type', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device type');
    mutableDevice.addDeviceTypes('', bridgedNode);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().tagList).toHaveLength(0);
    expect(mutableDevice.get().deviceTypes).toContain(bridgedNode);
    expect(mutableDevice.get().deviceTypes).not.toContain(powerSource);
    mutableDevice.logMutableDevice();

    mutableDevice.destroy();
  });

  it('should add a device types', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device types');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().tagList).toHaveLength(0);
    expect(mutableDevice.get().deviceTypes).toContain(bridgedNode);
    expect(mutableDevice.get().deviceTypes).toContain(powerSource);
    expect(mutableDevice.get().deviceTypes).not.toContain(electricalSensor);
    mutableDevice.logMutableDevice();

    mutableDevice.destroy();
  });

  it('should add a cluster ids', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device cluster ids');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addClusterServerIds('', PowerSource.id);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toContain(PowerSource.id);
    expect(mutableDevice.get().clusterServersIds).not.toContain(BridgedDeviceBasicInformation.id);
    mutableDevice.logMutableDevice();

    mutableDevice.destroy();
  });

  it('should add a cluster objects', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device cluster objs');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addClusterServerIds('', PowerSource.id);
    mutableDevice.addClusterServerObjs('', {
      id: OnOff.id,
      type: OnOffServer,
      options: optionsFor(OnOffServer, {}),
    });

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);
    mutableDevice.logMutableDevice();

    mutableDevice.destroy();
  });

  it('should add command handler', () => {
    function mockCommandHandler(): void {
      // Mock implementation
    }

    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device command handler');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addCommandHandler('', 'identify', mockCommandHandler);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().commandHandlers).toHaveLength(1);
    expect(mutableDevice.get().commandHandlers[0].command).toBe('identify');
    expect(mutableDevice.get().commandHandlers[0].handler).toBe(mockCommandHandler);
    mutableDevice.logMutableDevice();

    mutableDevice.destroy();
  });

  it('should add subscribe handler', () => {
    function mockSubscribeHandler(): void {
      // Mock implementation
    }

    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device subscribe handler');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addSubscribeHandler('', PowerSource.id, 'batChargeLevel', mockSubscribeHandler);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().subscribeHandlers).toHaveLength(1);
    expect(mutableDevice.get().subscribeHandlers[0].clusterId).toBe(PowerSource.id);
    expect(mutableDevice.get().subscribeHandlers[0].attribute).toBe('batChargeLevel');
    expect(mutableDevice.get().subscribeHandlers[0].listener).toBe(mockSubscribeHandler);
    mutableDevice.logMutableDevice();

    mutableDevice.destroy();
  });

  it('should addClusterServerBooleanState', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device boolean state');
    mutableDevice.addDeviceTypes('', bridgedNode, contactSensor);
    mutableDevice.addClusterServerBooleanState('', false);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerPowerSource', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device power source');
    mutableDevice.addDeviceTypes('', bridgedNode, contactSensor);
    mutableDevice.addClusterServerBatteryPowerSource('', PowerSource.BatChargeLevel.Critical, 200);
    mutableDevice.addClusterServerBatteryPowerSource('test', PowerSource.BatChargeLevel.Ok, null);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerPowerSource with rechargeable battery', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device rechargeable power source');
    mutableDevice.addDeviceTypes('', bridgedNode, contactSensor);
    mutableDevice.addClusterServerBatteryPowerSource('', PowerSource.BatChargeLevel.Ok, 200, true);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs[0].options).toMatchObject({ batChargeState: PowerSource.BatChargeState.Unknown, batFunctionalWhileCharging: true });

    mutableDevice.destroy();
  });

  it('should addClusterServerSmokeAlarmSmokeCoAlarm', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device smoke alarm');
    mutableDevice.addDeviceTypes('', bridgedNode, smokeCoAlarm);
    mutableDevice.addClusterServerSmokeAlarmSmokeCoAlarm('', SmokeCoAlarm.AlarmState.Normal);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs[0].options).toMatchObject({ smokeState: SmokeCoAlarm.AlarmState.Normal, expressedState: SmokeCoAlarm.ExpressedState.Normal });

    mutableDevice.destroy();
  });

  it('should addClusterServerSmokeAlarmSmokeCoAlarm with expressedState SmokeAlarm when the smoke alarm is active', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device smoke alarm active');
    mutableDevice.addDeviceTypes('', bridgedNode, smokeCoAlarm);
    mutableDevice.addClusterServerSmokeAlarmSmokeCoAlarm('', SmokeCoAlarm.AlarmState.Critical);

    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs[0].options).toMatchObject({
      smokeState: SmokeCoAlarm.AlarmState.Critical,
      expressedState: SmokeCoAlarm.ExpressedState.SmokeAlarm,
    });

    mutableDevice.destroy();
  });

  it('should addClusterServerCoAlarmSmokeCoAlarm', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device co alarm');
    mutableDevice.addDeviceTypes('', bridgedNode, smokeCoAlarm);
    mutableDevice.addClusterServerCoAlarmSmokeCoAlarm('', SmokeCoAlarm.AlarmState.Normal);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs[0].options).toMatchObject({ coState: SmokeCoAlarm.AlarmState.Normal, expressedState: SmokeCoAlarm.ExpressedState.Normal });

    mutableDevice.destroy();
  });

  it('should addClusterServerCoAlarmSmokeCoAlarm with expressedState CoAlarm when the CO alarm is active', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device co alarm active');
    mutableDevice.addDeviceTypes('', bridgedNode, smokeCoAlarm);
    mutableDevice.addClusterServerCoAlarmSmokeCoAlarm('', SmokeCoAlarm.AlarmState.Critical);

    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs[0].options).toMatchObject({ coState: SmokeCoAlarm.AlarmState.Critical, expressedState: SmokeCoAlarm.ExpressedState.CoAlarm });

    mutableDevice.destroy();
  });

  it('should addClusterServerColorTemperatureColorControl', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device color temperature');
    mutableDevice.addDeviceTypes('', bridgedNode, colorTemperatureLight);
    mutableDevice.addClusterServerColorTemperatureColorControl('', 153, 500);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerColorControl', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device color control');
    mutableDevice.addDeviceTypes('', bridgedNode, extendedColorLight);
    mutableDevice.addClusterServerColorControl('', 153, 500);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerAutoModeThermostat', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device auto mode thermostat');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerAutoModeThermostat('', 22, 18, 26, 10, 35);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerAutoModeThermostat with no local temperature', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device auto mode thermostat');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerAutoModeThermostat('', null, 18, 26, 10, 35);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerHeatingThermostat', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device heating thermostat');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerHeatingThermostat('', 22, 18, 10, 35);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerHeatingThermostat with no local temperature', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device heating thermostat');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerHeatingThermostat('', null, 18, 10, 35);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerCoolingThermostat', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device cooling thermostat');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerCoolingThermostat('', 22, 26, 10, 35);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerCoolingThermostat with no local temperature', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device cooling thermostat');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerCoolingThermostat('', null, 26, 10, 35);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerHeatingCoolingThermostat', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device heating cooling thermostat');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerHeatingCoolingThermostat('', 22, 23, 23, 10, 35);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerHeatingCoolingThermostat with no local temperature', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device heating cooling thermostat');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerHeatingCoolingThermostat('', null, 23, 23, 10, 35);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerDefaultFanControl', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device default fan control');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerDefaultFanControl('');

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerDefaultFanControl without the Auto feature', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device default fan control no auto');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerDefaultFanControl('', FanControl.FanMode.Off, FanControl.FanModeSequence.OffLowMedHigh);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerCompleteFanControl', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device complete fan control');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerCompleteFanControl('');

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addClusterServerCompleteFanControl without the Auto feature', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device complete fan control no auto');
    mutableDevice.addDeviceTypes('', bridgedNode, thermostat);
    mutableDevice.addClusterServerCompleteFanControl('', FanControl.FanMode.Off, FanControl.FanModeSequence.OffLowMedHigh);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addVacuum', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device vacuum');
    mutableDevice.addDeviceTypes('', bridgedNode, roboticVacuumCleaner);
    mutableDevice.addVacuum('');

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(2);

    mutableDevice.destroy();
  });

  it('should addValve', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device valve');
    mutableDevice.addDeviceTypes('', bridgedNode, waterValve);
    mutableDevice.addValve('', ValveConfigurationAndControl.ValveState.Open, 50, 5000, false);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addLiftTiltWindowCovering', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device lift and tilt cover');
    mutableDevice.addDeviceTypes('', bridgedNode, windowCovering);
    mutableDevice.addClusterServerIds('', WindowCovering.id);
    mutableDevice.addLiftTiltWindowCovering('');

    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs[0].id).toBe(WindowCovering.id);
    expect(mutableDevice.get().clusterServersObjs[0].options).toMatchObject({ type: WindowCovering.WindowCoveringType.TiltBlindLift, currentPositionLiftPercent100ths: 0 });

    mutableDevice.destroy();
  });

  it('should addTiltWindowCovering', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device tilt only cover');
    mutableDevice.addDeviceTypes('', bridgedNode, windowCovering);
    mutableDevice.addTiltWindowCovering('');

    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs[0].options).toMatchObject({ type: WindowCovering.WindowCoveringType.TiltBlindTiltOnly, currentPositionTiltPercent100ths: 0 });
    expect(mutableDevice.get().clusterServersObjs[0].options).not.toHaveProperty('currentPositionLiftPercent100ths');

    mutableDevice.destroy();
  });

  it('should addSelect', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device select');
    mutableDevice.addDeviceTypes('', bridgedNode, genericSwitch);
    mutableDevice.addSelect('', 'Select an option', ['Option 1', 'Option 2']);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addOnOff', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device on off');
    mutableDevice.addDeviceTypes('', bridgedNode, onOffLight);
    mutableDevice.addOnOff('', true);

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addBasicVideoPlayer', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device basic video player');
    mutableDevice.addDeviceTypes('', bridgedNode, basicVideoPlayer);
    mutableDevice.addBasicVideoPlayer('');

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should addKeypadInput', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device keypad input');
    mutableDevice.addDeviceTypes('', bridgedNode, basicVideoPlayer);
    mutableDevice.addKeypadInput('');

    expect(mutableDevice.get()).toBeDefined();
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    mutableDevice.destroy();
  });

  it('should create a MatterbridgeDevice', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device composed');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addDeviceTypes('', onOffLightSwitch, dimmerSwitch, colorDimmerSwitch);
    mutableDevice.addDeviceTypes('', onOffPlugInUnit, dimmablePlugInUnit);
    mutableDevice.addDeviceTypes('', onOffLight, dimmableLight, colorTemperatureLight, extendedColorLight);
    mutableDevice.addClusterServerIds('', PowerSource.id);
    mutableDevice.addClusterServerIds('', PowerSource.id, OnOff.id);
    mutableDevice.addClusterServerObjs('', {
      id: OnOff.id,
      type: OnOffLightingServer,
      options: optionsFor(OnOffLightingServer, { onOff: false }),
    });

    expect(mutableDevice.get().deviceTypes).toHaveLength(13);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(3);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    device = mutableDevice.create();
    expect(device).toBeDefined();
    expect(mutableDevice.get().deviceTypes).toHaveLength(5);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(2); // OnOff and BridgedDeviceBasicInformation

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode', 'PowerSource', 'ColorDimmerSwitch', 'DimmablePlugInUnit', 'ExtendedColorLight']);
    expect(device.getAllClusterServerNames()).toEqual([
      'descriptor',
      'matterbridge',
      'onOff',
      'bridgedDeviceBasicInformation',
      'powerSource',
      'identify',
      'groups',
      'scenesManagement',
      'levelControl',
      'colorControl',
    ]);

    // The switch device types require their client clusters (Matter 1.6.1)
    device.addRequiredClusterClients();
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should create a MatterbridgeDevice without server mode', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device Without Server');

    mutableDevice.addDeviceTypes('', bridgedNode, powerSource, onOffLightSwitch);
    mutableDevice.addClusterServerIds('', PowerSource.id, OnOff.id);

    expect(mutableDevice.get().deviceTypes).toHaveLength(3);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(2);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(0);

    device = mutableDevice.create();
    expect(device).toBeDefined();
    expect(device.deviceTypes.get(bridgedNode.code)).toBeDefined();
    expect(device.deviceTypes.get(powerSource.code)).toBeDefined();
    expect(device.deviceTypes.get(onOffLightSwitch.code)).toBeDefined();
    expect(device.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'powerSource', 'onOff', 'identify']);

    // The switch device types require their client clusters (Matter 1.6.1)
    device.addRequiredClusterClients();
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should create a MatterbridgeDevice with server mode', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device With Server');
    mutableDevice.setMode('server');

    mutableDevice.addDeviceTypes('', bridgedNode, powerSource, onOffLightSwitch);
    mutableDevice.addClusterServerIds('', PowerSource.id, OnOff.id);

    expect(mutableDevice.get().deviceTypes).toHaveLength(3);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(2);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(0);

    device = mutableDevice.create();
    expect(device).toBeDefined();
    expect(device.deviceTypes.get(bridgedNode.code)).toBeUndefined();
    expect(device.deviceTypes.get(powerSource.code)).toBeDefined();
    expect(device.deviceTypes.get(onOffLightSwitch.code)).toBeDefined();
    expect(device.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'powerSource', 'onOff', 'identify']);

    // await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should create a simple fan device', async () => {
    const subscribeHandler = vi.fn((newValue, oldValue, context, endpointName, clusterId, attribute) => {});

    // setDebug(true);

    const mutableDevice = new MutableDevice(mockMatterbridge, 'Simple Fan Device');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource, fan);
    mutableDevice.addSubscribeHandler('', FanControl.id, 'fanMode', subscribeHandler);
    mutableDevice.addSubscribeHandler('', FanControl.id, 'percentSetting', subscribeHandler);
    mutableDevice.addSubscribeHandler('', FanControl.id, 'rockSetting', subscribeHandler);
    mutableDevice.addSubscribeHandler('', FanControl.id, 'airflowDirection', subscribeHandler);

    expect(mutableDevice.get().deviceTypes).toHaveLength(3);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(0);

    device = mutableDevice.create();
    expect(device).toBeDefined();
    mutableDevice.logMutableDevice();
    expect(subscribeAttributeMatterbridgeEndpointSpy).toHaveBeenCalledTimes(2);

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode', 'PowerSource', 'Fan']);
    expect(device.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'powerSource', 'identify', 'groups', 'fanControl']);
    expect(device.getChildEndpoints().length).toBe(0);

    expect(await addDevice(aggregator, device)).toBe(true);

    expect(subscribeHandler).toHaveBeenCalledTimes(0);
    await device.setAttribute(FanControl.id, 'fanMode', FanControl.FanMode.Auto);
    await device.setAttribute(FanControl.id, 'percentSetting', 50);
    expect(subscribeHandler).toHaveBeenCalledTimes(4);

    mutableDevice.destroy();
    // setDebug(false);
  });

  it('should create a composed complete fan device', async () => {
    const subscribeHandler = vi.fn((newValue, oldValue, context, endpointName, clusterId, attribute) => {});

    // setDebug(true);
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Complete Fan Device');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);

    mutableDevice.addDeviceTypes('fan', fan);
    mutableDevice.addClusterServerCompleteFanControl('fan');
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'fanMode', subscribeHandler);
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'percentSetting', subscribeHandler);
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'rockSetting', subscribeHandler);
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'airflowDirection', subscribeHandler);
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'windSetting', subscribeHandler); // WindSetting is not only available in complete mode

    expect(mutableDevice.get('').deviceTypes).toHaveLength(2);
    expect(mutableDevice.get('fan').deviceTypes).toHaveLength(1);
    expect(mutableDevice.get('fan').clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get('fan').clusterServersObjs).toHaveLength(1);

    device = mutableDevice.create();
    expect(device).toBeDefined();
    mutableDevice.logMutableDevice();
    expect(subscribeAttributeMatterbridgeEndpointSpy).toHaveBeenCalledTimes(5);

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode', 'PowerSource']);
    expect(device.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'powerSource']);
    expect(device.getChildEndpoints().length).toBe(1);

    // Verify child endpoint exists and retains its clusters
    const childEndpoint = mutableDevice.getEndpoint('fan');
    expect(childEndpoint).toBeDefined();
    expect(Array.from(childEndpoint.deviceTypes.values()).map((d) => d.name)).toEqual(['Fan']);
    expect(childEndpoint.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'fanControl', 'identify', 'groups']);

    expect(await aggregator.add(device)).toBe(device);

    expect(subscribeHandler).toHaveBeenCalledTimes(0);
    await childEndpoint.setAttribute(FanControl.id, 'fanMode', FanControl.FanMode.Auto);
    await childEndpoint.setAttribute(FanControl.id, 'percentSetting', 50);
    expect(subscribeHandler).toHaveBeenCalledTimes(4);

    // setDebug(false);

    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should create a composed complete fan device and remap', async () => {
    const subscribeHandler = vi.fn((newValue, oldValue, context, endpointName, clusterId, attribute) => {});

    // setDebug(true);
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Complete Fan Device Remap');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);

    mutableDevice.addDeviceTypes('fan', fan);
    mutableDevice.addClusterServerCompleteFanControl('fan');
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'fanMode', subscribeHandler);
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'percentSetting', subscribeHandler);
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'rockSetting', subscribeHandler);
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'airflowDirection', subscribeHandler);
    mutableDevice.addSubscribeHandler('fan', FanControl.id, 'windSetting', subscribeHandler); // WindSetting is not only available in complete mode

    expect(mutableDevice.get('').deviceTypes).toHaveLength(2);
    expect(mutableDevice.get('fan').deviceTypes).toHaveLength(1);
    expect(mutableDevice.get('fan').clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get('fan').clusterServersObjs).toHaveLength(1);

    device = mutableDevice.create(true);
    expect(device).toBeDefined();
    mutableDevice.logMutableDevice();
    expect(subscribeAttributeMatterbridgeEndpointSpy).toHaveBeenCalledTimes(5);

    // Verify the remap
    expect(mutableDevice.size()).toBe(1);
    expect(mutableDevice.getEndpoints().size).toBe(1);
    expect(Array.from(mutableDevice.getRemappedEndpoints())).toEqual(['fan']);

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode', 'PowerSource', 'Fan']);
    expect(device.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'fanControl', 'bridgedDeviceBasicInformation', 'identify', 'groups', 'powerSource']);
    expect(device.getChildEndpoints().length).toBe(0);

    expect(await aggregator.add(device)).toBe(device);

    expect(subscribeHandler).toHaveBeenCalledTimes(0);
    await device.setAttribute(FanControl.id, 'fanMode', FanControl.FanMode.Auto);
    await device.setAttribute(FanControl.id, 'percentSetting', 50);
    expect(subscribeHandler).toHaveBeenCalledTimes(4);

    // setDebug(false);

    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should create a MatterbridgeDevice without superset device types I', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test DeviceI');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addDeviceTypes('', onOffLightSwitch, colorDimmerSwitch);
    mutableDevice.addDeviceTypes('', onOffPlugInUnit, dimmablePlugInUnit);
    mutableDevice.addDeviceTypes('', onOffLight, colorTemperatureLight, extendedColorLight);
    mutableDevice.addClusterServerIds('', PowerSource.id);
    mutableDevice.addClusterServerIds('', PowerSource.id, OnOff.id);
    mutableDevice.addClusterServerObjs('', {
      id: OnOff.id,
      type: OnOffLightingServer,
      options: optionsFor(OnOffLightingServer, { onOff: false }),
    });

    expect(mutableDevice.get().deviceTypes).toHaveLength(11);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(3);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    device = mutableDevice.create();
    expect(device).toBeDefined();
    expect(mutableDevice.size()).toBe(1);
    expect(mutableDevice.getEndpoints().size).toBe(1);
    expect(mutableDevice.get().deviceTypes).toHaveLength(5);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(2); // OnOff and BridgedDeviceBasicInformation

    expect(Object.keys(device.behaviors.supported)).toHaveLength(10); // ["descriptor", "matterbridge", "onOff", "bridgedDeviceBasicInformation", "powerSource", "identify", "groups", "scenesManagement", "levelControl", "colorControl"]
    expect(device.hasClusterServer(BridgedDeviceBasicInformation.id)).toBeTruthy();
    expect(device.hasClusterServer(Descriptor.id)).toBeTruthy();
    expect(device.hasClusterServer(PowerSource.id)).toBeTruthy();
    expect(device.hasClusterServer(Identify.id)).toBeTruthy();
    expect(device.hasClusterServer(Groups.id)).toBeTruthy();
    expect(device.hasClusterServer(OnOff.id)).toBeTruthy();
    expect(device.hasClusterServer(LevelControl.id)).toBeTruthy();
    expect(device.hasClusterServer(ColorControl.id)).toBeTruthy();

    // The switch device types require their client clusters (Matter 1.6.1)
    device.addRequiredClusterClients();
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should create a MatterbridgeDevice without superset device types II', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test DeviceII');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addDeviceTypes('', onOffLightSwitch, colorDimmerSwitch);
    mutableDevice.addDeviceTypes('', onOffPlugInUnit, dimmablePlugInUnit);
    mutableDevice.addDeviceTypes('', onOffLight, extendedColorLight);
    mutableDevice.addClusterServerIds('', PowerSource.id);
    mutableDevice.addClusterServerIds('', PowerSource.id, OnOff.id);
    mutableDevice.addClusterServerObjs('', {
      id: OnOff.id,
      type: OnOffLightingServer,
      options: optionsFor(OnOffLightingServer, { onOff: false }),
    });

    expect(mutableDevice.get().deviceTypes).toHaveLength(10);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(3);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    device = mutableDevice.create();
    expect(device).toBeDefined();
    expect(mutableDevice.size()).toBe(1);
    expect(mutableDevice.getEndpoints().size).toBe(1);
    expect(mutableDevice.get().deviceTypes).toHaveLength(5);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(2); // OnOff and BridgedDeviceBasicInformation

    expect(Object.keys(device.behaviors.supported)).toHaveLength(10); // ["descriptor", "matterbridge", "onOff", "bridgedDeviceBasicInformation", "powerSource", "identify", "groups", "scenesManagement", "levelControl", "colorControl"]
    expect(device.hasClusterServer(BridgedDeviceBasicInformation.id)).toBeTruthy();
    expect(device.hasClusterServer(Descriptor.id)).toBeTruthy();
    expect(device.hasClusterServer(PowerSource.id)).toBeTruthy();
    expect(device.hasClusterServer(Identify.id)).toBeTruthy();
    expect(device.hasClusterServer(Groups.id)).toBeTruthy();
    expect(device.hasClusterServer(OnOff.id)).toBeTruthy();
    expect(device.hasClusterServer(LevelControl.id)).toBeTruthy();
    expect(device.hasClusterServer(ColorControl.id)).toBeTruthy();

    // The switch device types require their client clusters (Matter 1.6.1)
    device.addRequiredClusterClients();
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should create a MatterbridgeDevice without superset device types III', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test DeviceIII');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addDeviceTypes('', onOffLightSwitch, colorDimmerSwitch);
    mutableDevice.addDeviceTypes('', onOffPlugInUnit, dimmablePlugInUnit);
    mutableDevice.addDeviceTypes('', dimmableLight, extendedColorLight);
    mutableDevice.addClusterServerIds('', PowerSource.id);
    mutableDevice.addClusterServerIds('', PowerSource.id, OnOff.id);
    mutableDevice.addClusterServerObjs('', {
      id: OnOff.id,
      type: OnOffLightingServer,
      options: optionsFor(OnOffLightingServer, { onOff: false }),
    });

    expect(mutableDevice.get().deviceTypes).toHaveLength(10);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(3);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1);

    device = mutableDevice.create();
    expect(device).toBeDefined();
    expect(mutableDevice.get().deviceTypes).toHaveLength(5);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(1);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(2); // OnOff and BridgedDeviceBasicInformation

    expect(Object.keys(device.behaviors.supported)).toHaveLength(10); // ["descriptor", "matterbridge", "onOff", "bridgedDeviceBasicInformation", "powerSource", "identify", "groups", "scenesManagement", "levelControl", "colorControl"]
    expect(device.hasClusterServer(BridgedDeviceBasicInformation.id)).toBeTruthy();
    expect(device.hasClusterServer(Descriptor.id)).toBeTruthy();
    expect(device.hasClusterServer(PowerSource.id)).toBeTruthy();
    expect(device.hasClusterServer(Identify.id)).toBeTruthy();
    expect(device.hasClusterServer(Groups.id)).toBeTruthy();
    expect(device.hasClusterServer(OnOff.id)).toBeTruthy();
    expect(device.hasClusterServer(LevelControl.id)).toBeTruthy();
    expect(device.hasClusterServer(ColorControl.id)).toBeTruthy();

    // The switch device types require their client clusters (Matter 1.6.1)
    device.addRequiredClusterClients();
    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  it('should create a MatterbridgeDevice with child endpoint', async () => {
    const commandHandler = vi.fn(async (data, endpointName, command) => {});
    const subscribeHandler = vi.fn((newValue, oldValue, context, endpointName, clusterId, attribute) => {});

    // setDebug(true);

    const mutableDevice = new MutableDevice(mockMatterbridge, 'Test Device With Child', '01233456789abcdef');
    mutableDevice.setComposedType('Hass Device');
    mutableDevice.setConfigUrl('http://example.com/config');
    mutableDevice.addDeviceTypes('', bridgedNode, powerSource, onOffLight, dimmableLight, colorTemperatureLight, extendedColorLight);
    mutableDevice.addCommandHandler('', 'identify', commandHandler);
    mutableDevice.addSubscribeHandler('', OnOff.id, 'onOff', subscribeHandler);

    expect(mutableDevice.get().deviceTypes).toHaveLength(6);
    expect(mutableDevice.get().tagList).toHaveLength(0);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(0);
    expect(mutableDevice.get().commandHandlers).toHaveLength(1);
    expect(mutableDevice.get().subscribeHandlers).toHaveLength(1);

    mutableDevice.setFriendlyName('child1', 'Child 1');
    mutableDevice.addDeviceTypes('child1', onOffLightSwitch, dimmerSwitch, colorDimmerSwitch);
    mutableDevice.addClusterServerIds('child1', OnOff.id);
    mutableDevice.addClusterServerObjs(
      'child1',
      {
        id: OnOff.id,
        type: OnOffLightingServer,
        options: optionsFor(OnOffLightingServer, { onOff: false }),
      },
      {
        id: LevelControl.id,
        type: LevelControlServer,
        options: optionsFor(LevelControlServer, { currentLevel: 100 }),
      },
    );
    mutableDevice.addCommandHandler('child1', 'identify', commandHandler);
    mutableDevice.addSubscribeHandler('child1', OnOff.id, 'onOff', subscribeHandler);

    expect(mutableDevice.get('child1').deviceTypes).toHaveLength(3);
    expect(mutableDevice.get('child1').tagList).toHaveLength(0);
    expect(mutableDevice.get('child1').clusterServersIds).toHaveLength(1);
    expect(mutableDevice.get('child1').clusterServersObjs).toHaveLength(2);
    expect(mutableDevice.get('child1').commandHandlers).toHaveLength(1);
    expect(mutableDevice.get('child1').subscribeHandlers).toHaveLength(1);

    mutableDevice.setFriendlyName('child2', 'Child 2');
    mutableDevice.addDeviceTypes('child2', onOffPlugInUnit);
    mutableDevice.addClusterServerObjs('child2', {
      id: OnOff.id,
      type: OnOffLightingServer,
      options: optionsFor(OnOffLightingServer, { onOff: false }),
    });
    mutableDevice.addTagLists('child2', {
      mfgCode: null,
      namespaceId: Namespace.CommonClosure,
      tag: 1,
      label: 'Test',
    });
    mutableDevice.addCommandHandler('child2', 'identify', commandHandler);
    mutableDevice.addSubscribeHandler('child2', OnOff.id, 'onOff', subscribeHandler);

    expect(mutableDevice.get('child2').deviceTypes).toHaveLength(1);
    expect(mutableDevice.get('child2').tagList).toHaveLength(1);
    expect(mutableDevice.get('child2').clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get('child2').clusterServersObjs).toHaveLength(1);
    expect(mutableDevice.get('child2').commandHandlers).toHaveLength(1);
    expect(mutableDevice.get('child2').subscribeHandlers).toHaveLength(1);

    device = mutableDevice.create();
    expect(device).toBeDefined();
    expect(device).toBeInstanceOf(MatterbridgeEndpoint);
    expect(device.configUrl).toBe('http://example.com/config');
    expect(mutableDevice.size()).toBe(3);
    expect(mutableDevice.getEndpoints().size).toBe(3);

    // setLogLevel() called after create() must propagate to the main endpoint and all the already created child endpoints
    for (const endpoint of mutableDevice.getEndpoints().values()) expect(endpoint.log.logLevel).not.toBe(LogLevel.NONE);
    mutableDevice.setLogLevel(LogLevel.NONE);
    for (const endpoint of mutableDevice.getEndpoints().values()) expect(endpoint.log.logLevel).toBe(LogLevel.NONE);

    // The switch device types require their client clusters (Matter 1.6.1)
    mutableDevice.getEndpoint('child1').addRequiredClusterClients();
    await addDevice(aggregator, device);

    expect(mutableDevice.get().deviceTypes).toHaveLength(3);
    expect(mutableDevice.get().tagList).toHaveLength(0);
    expect(mutableDevice.get().clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get().clusterServersObjs).toHaveLength(1); // BridgedDeviceBasicInformation
    expect(mutableDevice.get().commandHandlers).toHaveLength(1);
    expect(mutableDevice.get().subscribeHandlers).toHaveLength(1);
    expect(Object.keys(device.behaviors.supported)).toEqual([
      'descriptor',
      'matterbridge',
      'bridgedDeviceBasicInformation',
      'powerSource',
      'identify',
      'groups',
      'scenesManagement',
      'onOff',
      'levelControl',
      'colorControl',
      'fixedLabel',
    ]);
    expect(device.hasClusterServer(Descriptor.id)).toBeTruthy();
    expect(device.hasClusterServer(BridgedDeviceBasicInformation.id)).toBeTruthy();
    expect(device.hasClusterServer(PowerSource.id)).toBeTruthy();
    expect(device.hasClusterServer(FixedLabel.id)).toBeTruthy();
    expect(device.getChildEndpoints()).toHaveLength(2);

    expect(mutableDevice.get('child1').deviceTypes).toHaveLength(1);
    expect(mutableDevice.get('child1').tagList).toHaveLength(0);
    expect(mutableDevice.get('child1').clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get('child1').clusterServersObjs).toHaveLength(2);
    expect(mutableDevice.get('child1').commandHandlers).toHaveLength(1);
    expect(mutableDevice.get('child1').subscribeHandlers).toHaveLength(1);
    expect(Object.keys(mutableDevice.getEndpoint('child1').behaviors.supported)).toEqual(['descriptor', 'matterbridge', 'onOff', 'levelControl', 'identify', 'binding']);

    expect(mutableDevice.get('child2').deviceTypes).toHaveLength(1);
    expect(mutableDevice.get('child2').tagList).toHaveLength(1);
    expect(mutableDevice.get('child2').clusterServersIds).toHaveLength(0);
    expect(mutableDevice.get('child2').clusterServersObjs).toHaveLength(1);
    expect(mutableDevice.get('child2').commandHandlers).toHaveLength(1);
    expect(mutableDevice.get('child2').subscribeHandlers).toHaveLength(1);
    expect(Object.keys(mutableDevice.getEndpoint('child2').behaviors.supported)).toEqual(['descriptor', 'matterbridge', 'onOff', 'identify', 'groups', 'scenesManagement']);

    expect(mutableDevice.getEndpoint()).toBeDefined();
    expect(mutableDevice.getEndpoint('child1')).toBeDefined();
    expect(mutableDevice.getEndpoint('child2')).toBeDefined();

    vi.clearAllMocks();
    await mutableDevice.getEndpoint('').executeCommandHandler('identify', { identifyTime: 10 }, 'identify', {} as any, {} as any);
    expect(commandHandler).toHaveBeenCalledWith({ endpoint: {}, cluster: 'identify', command: 'identify', attributes: {}, request: { identifyTime: 10 } }, '', 'identify');

    vi.clearAllMocks();
    await mutableDevice.getEndpoint('child1').executeCommandHandler('identify', { identifyTime: 10 }, 'identify', {} as any, {} as any);
    expect(commandHandler).toHaveBeenCalledWith({ endpoint: {}, cluster: 'identify', command: 'identify', attributes: {}, request: { identifyTime: 10 } }, 'child1', 'identify');

    vi.clearAllMocks();
    await mutableDevice.getEndpoint('child2').executeCommandHandler('identify', { identifyTime: 10 }, 'identify', {} as any, {} as any);
    expect(commandHandler).toHaveBeenCalledWith({ endpoint: {}, cluster: 'identify', command: 'identify', attributes: {}, request: { identifyTime: 10 } }, 'child2', 'identify');

    vi.clearAllMocks();

    await invokeSubscribeHandler(mutableDevice.getEndpoint(), OnOff.id, 'onOff', false, true);
    expect(subscribeHandler).toHaveBeenCalledWith(false, true, expect.anything(), '', OnOff.id, 'onOff');

    vi.clearAllMocks();

    await invokeSubscribeHandler(mutableDevice.getEndpoint('child1'), OnOff.id, 'onOff', false, true);
    expect(subscribeHandler).toHaveBeenCalledWith(false, true, expect.anything(), 'child1', OnOff.id, 'onOff');

    vi.clearAllMocks();

    await invokeSubscribeHandler(mutableDevice.getEndpoint('child2'), OnOff.id, 'onOff', false, true);
    expect(subscribeHandler).toHaveBeenCalledWith(false, true, expect.anything(), 'child2', OnOff.id, 'onOff');

    mutableDevice.destroy();

    // setDebug(false);
  });

  test('should remap child endpoints into main endpoint when no duplicates exist', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Remap Test Device');

    mutableDevice.addDeviceTypes('', bridgedNode);

    mutableDevice.setFriendlyName('child1', 'Child 1');
    mutableDevice.addDeviceTypes('child1', onOffLight);
    mutableDevice.addClusterServerObjs('child1', {
      id: OnOff.id,
      type: OnOffLightingServer,
      options: optionsFor(OnOffLightingServer, { onOff: false }),
    });

    mutableDevice.setFriendlyName('child2', 'Child 2');
    mutableDevice.addDeviceTypes('child2', powerSource);
    mutableDevice.addClusterServerIds('child2', PowerSource.id);

    expect(mutableDevice.size()).toBe(3); // main + 2 children before remap

    device = mutableDevice.create(true); // remap enabled
    expect(device).toBeDefined();
    expect(mutableDevice.size()).toBe(1); // only main endpoint remains
    expect(mutableDevice.getEndpoints().size).toBe(1);
    expect(mutableDevice.getRemappedEndpoints().size).toBe(2);
    expect(Array.from(mutableDevice.getRemappedEndpoints())).toEqual(['child1', 'child2']);
    expect(mutableDevice.getSplitEndpoints().size).toBe(0);

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode', 'OnOffLight', 'PowerSource']);
    expect(device.getAllClusterServerNames()).toEqual([
      'descriptor',
      'matterbridge',
      'onOff',
      'bridgedDeviceBasicInformation',
      'powerSource',
      'identify',
      'groups',
      'scenesManagement',
    ]);
    expect(device.getChildEndpoints().length).toBe(0);

    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  test('should remap child endpoints into main endpoint for climate device', async () => {
    // setDebug(true);
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Remap Climate Device');

    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addClusterServerBatteryPowerSource('', PowerSource.BatChargeLevel.Ok, 200);

    mutableDevice.addDeviceTypes('temperature', temperatureSensor);
    mutableDevice.addClusterServerIds('temperature', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('temperature', 'Temperature Sensor');

    mutableDevice.addDeviceTypes('humidity', humiditySensor);
    mutableDevice.addClusterServerIds('humidity', RelativeHumidityMeasurement.id);
    mutableDevice.setFriendlyName('humidity', 'Humidity Sensor');

    mutableDevice.addDeviceTypes('pressure', pressureSensor);
    mutableDevice.addClusterServerIds('pressure', PressureMeasurement.id);
    mutableDevice.setFriendlyName('pressure', 'Pressure Sensor');

    expect(mutableDevice.size()).toBe(4);
    device = mutableDevice.create(true);
    expect(device).toBeDefined();
    expect(mutableDevice.size()).toBe(1);
    expect(mutableDevice.getEndpoints().size).toBe(1);
    expect(mutableDevice.getRemappedEndpoints().size).toBe(3);
    expect(Array.from(mutableDevice.getRemappedEndpoints())).toEqual(['temperature', 'humidity', 'pressure']);
    expect(mutableDevice.getSplitEndpoints().size).toBe(0);

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode', 'PowerSource', 'TemperatureSensor', 'HumiditySensor', 'PressureSensor']);
    expect(device.getAllClusterServerNames()).toEqual([
      'descriptor',
      'matterbridge',
      'powerSource',
      'bridgedDeviceBasicInformation',
      'identify',
      'temperatureMeasurement',
      'relativeHumidityMeasurement',
      'pressureMeasurement',
    ]);
    expect(device.getChildEndpoints().length).toBe(0);
    // setDebug(false);

    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  test('should partially remap child endpoints into main endpoint for climate device', async () => {
    // setDebug(true);
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Partially Remap Climate Device');

    mutableDevice.addDeviceTypes('', bridgedNode, powerSource);
    mutableDevice.addClusterServerBatteryPowerSource('', PowerSource.BatChargeLevel.Ok, 200);

    mutableDevice.addDeviceTypes('temperature', temperatureSensor);
    mutableDevice.addClusterServerIds('temperature', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('temperature', 'Temperature Sensor');

    mutableDevice.addDeviceTypes('humidity', humiditySensor);
    mutableDevice.addClusterServerIds('humidity', RelativeHumidityMeasurement.id);
    mutableDevice.setFriendlyName('humidity', 'Humidity Sensor');

    mutableDevice.addDeviceTypes('pressure', pressureSensor);
    mutableDevice.addClusterServerIds('pressure', PressureMeasurement.id);
    mutableDevice.setFriendlyName('pressure', 'Pressure Sensor');

    mutableDevice.addDeviceTypes('temperature out', temperatureSensor);
    mutableDevice.addClusterServerIds('temperature out', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('temperature out', 'Temperature Out Sensor');

    expect(mutableDevice.size()).toBe(5);
    device = mutableDevice.create(true);
    expect(device).toBeDefined();
    expect(mutableDevice.size()).toBe(3);
    expect(mutableDevice.getEndpoints().size).toBe(3);
    expect(mutableDevice.getRemappedEndpoints().size).toBe(2);
    expect(Array.from(mutableDevice.getRemappedEndpoints())).toEqual(['humidity', 'pressure']);
    expect(mutableDevice.getSplitEndpoints().size).toBe(2);
    expect(Array.from(mutableDevice.getSplitEndpoints())).toEqual(['temperature', 'temperature out']);
    // The two temperatureSensor siblings get a Common Number tag labeled with the friendly name (Matter 1.6.1)
    expect(mutableDevice.get('temperature').tagList).toEqual([{ mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 1, label: 'Temperature Sensor' }]);
    expect(mutableDevice.get('temperature out').tagList).toEqual([{ mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 2, label: 'Temperature Out Sensor' }]);

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode', 'PowerSource', 'HumiditySensor', 'PressureSensor']);
    expect(device.getAllClusterServerNames()).toEqual([
      'descriptor',
      'matterbridge',
      'powerSource',
      'bridgedDeviceBasicInformation',
      'identify',
      'relativeHumidityMeasurement',
      'pressureMeasurement',
    ]);
    expect(device.getChildEndpoints().length).toBe(2);

    // Verify temperature endpoint exists and retains its clusters
    const childEndpoint = mutableDevice.getEndpoint('temperature');
    expect(childEndpoint).toBeDefined();
    expect(Array.from(childEndpoint.deviceTypes.values()).map((d) => d.name)).toEqual(['TemperatureSensor']);
    expect(childEndpoint.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'identify', 'temperatureMeasurement']);

    // Verify temperature endpoint exists and retains its clusters
    const childEndpoint2 = mutableDevice.getEndpoint('temperature out');
    expect(childEndpoint2).toBeDefined();
    expect(Array.from(childEndpoint2.deviceTypes.values()).map((d) => d.name)).toEqual(['TemperatureSensor']);
    expect(childEndpoint2.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'identify', 'temperatureMeasurement']);

    await addDevice(aggregator, device);
    mutableDevice.destroy();

    // setDebug(false);
  });

  test('should add a tagList only to untagged sibling child endpoints with the same device type', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Sibling TagList Device');
    mutableDevice.addDeviceTypes('', bridgedNode);

    mutableDevice.addDeviceTypes('tagged', temperatureSensor);
    mutableDevice.addClusterServerIds('tagged', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('tagged', 'Tagged Sensor');
    mutableDevice.addTagLists('tagged', { mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 9, label: 'Tagged' });

    mutableDevice.addDeviceTypes('long', temperatureSensor);
    mutableDevice.addClusterServerIds('long', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('long', 'L'.repeat(70));

    mutableDevice.addDeviceTypes('short', temperatureSensor);
    mutableDevice.addClusterServerIds('short', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('short', 'Short Sensor');

    device = mutableDevice.create();
    expect(device).toBeDefined();

    // The explicit tagList is kept, the untagged siblings get a Common Number tag with the friendly name cut to 64 characters
    expect(mutableDevice.get('tagged').tagList).toEqual([{ mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 9, label: 'Tagged' }]);
    expect(mutableDevice.get('long').tagList).toEqual([{ mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 1, label: 'L'.repeat(64) }]);
    expect(mutableDevice.get('short').tagList).toEqual([{ mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 2, label: 'Short Sensor' }]);

    expect(await addDevice(aggregator, device)).toBe(true);
    expect(mutableDevice.getEndpoint('long').getAttribute(Descriptor.id, 'tagList')).toEqual([
      { mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 1, label: 'L'.repeat(64) },
    ]);
    mutableDevice.destroy();
  });

  test('should not reuse a Common Number tag already used by a sibling child endpoint', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Sibling TagList Collision Device');
    mutableDevice.addDeviceTypes('', bridgedNode);

    mutableDevice.addDeviceTypes('first', temperatureSensor);
    mutableDevice.addClusterServerIds('first', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('first', 'Temperature');
    mutableDevice.addTagLists('first', { mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 1, label: 'Temperature' });

    mutableDevice.addDeviceTypes('second', temperatureSensor);
    mutableDevice.addClusterServerIds('second', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('second', 'Temperature');

    device = mutableDevice.create();
    expect(device).toBeDefined();

    // Common Number 1 is taken by the explicit tag of the first sibling, so the second gets 2
    expect(mutableDevice.get('first').tagList).toEqual([{ mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 1, label: 'Temperature' }]);
    expect(mutableDevice.get('second').tagList).toEqual([{ mfgCode: null, namespaceId: Namespace.CommonNumber, tag: 2, label: 'Temperature' }]);

    expect(await addDevice(aggregator, device)).toBe(true);
    mutableDevice.destroy();
  });

  test('should skip the tagList when all the Common Number tags are used by the siblings', () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Sibling TagList Exhausted Device');
    mutableDevice.addDeviceTypes('', bridgedNode);

    mutableDevice.addDeviceTypes('full', temperatureSensor);
    mutableDevice.addClusterServerIds('full', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('full', 'Full');
    for (let tag = 1; tag <= 30; tag++) mutableDevice.addTagLists('full', { mfgCode: null, namespaceId: Namespace.CommonNumber, tag, label: null });

    mutableDevice.addDeviceTypes('untagged', temperatureSensor);
    mutableDevice.addClusterServerIds('untagged', TemperatureMeasurement.id);
    mutableDevice.setFriendlyName('untagged', 'Untagged');

    device = mutableDevice.create();
    expect(device).toBeDefined();

    // Common Number 1 to 30 are taken, so no tag is added
    expect(mutableDevice.get('full').tagList).toHaveLength(30);
    expect(mutableDevice.get('untagged').tagList).toEqual([]);

    mutableDevice.destroy();
  });

  test('should NOT remap child endpoint when duplicate device types exist in main', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'No Remap Duplicate Device Types');

    mutableDevice.addDeviceTypes('', bridgedNode, onOffLight);

    mutableDevice.addDeviceTypes('child1', onOffLight);
    mutableDevice.addClusterServerObjs('child1', {
      id: OnOff.id,
      type: OnOffLightingServer,
      options: optionsFor(OnOffLightingServer, { onOff: true }),
    });
    mutableDevice.setFriendlyName('child1', 'Child 1');

    expect(mutableDevice.size()).toBe(2); // main + child before remap
    device = mutableDevice.create(true);
    expect(device).toBeDefined();
    expect(mutableDevice.size()).toBe(2); // child1 should remain because of duplicate device type
    expect(mutableDevice.getEndpoints().size).toBe(2);
    expect(mutableDevice.getRemappedEndpoints().size).toBe(0);
    expect(mutableDevice.getSplitEndpoints().size).toBe(1);
    expect(Array.from(mutableDevice.getSplitEndpoints())).toEqual(['child1']);
    expect(mutableDevice.has('child1')).toBeTruthy();

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode', 'OnOffLight']);
    expect(device.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'identify', 'groups', 'scenesManagement', 'onOff']);

    // Verify child endpoint exists and retains its clusters
    const childEndpoint = mutableDevice.getEndpoint('child1');
    expect(childEndpoint).toBeDefined();
    expect(Array.from(childEndpoint.deviceTypes.values()).map((d) => d.name)).toEqual(['OnOffLight']);
    expect(childEndpoint.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'onOff', 'identify', 'groups', 'scenesManagement']);

    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  test('should NOT remap child endpoint when duplicate cluster server ids exist', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'No Remap Duplicate ClusterId');
    // Main endpoint: only bridgedNode + OnOff cluster id
    mutableDevice.addDeviceTypes('', bridgedNode);
    mutableDevice.addClusterServerIds('', OnOff.id);
    // Child endpoint: unique device type (powerSource) but duplicate OnOff cluster id
    mutableDevice.setFriendlyName('child1', 'Child 1');
    mutableDevice.addDeviceTypes('child1', powerSource);
    mutableDevice.addClusterServerIds('child1', OnOff.id);

    expect(mutableDevice.size()).toBe(2);
    device = mutableDevice.create(true);
    expect(device).toBeDefined();
    expect(mutableDevice.size()).toBe(2); // Remap should be blocked by duplicate cluster server id
    expect(mutableDevice.getEndpoints().size).toBe(2);
    expect(mutableDevice.getRemappedEndpoints().size).toBe(0);
    expect(mutableDevice.getSplitEndpoints().size).toBe(1);
    expect(Array.from(mutableDevice.getSplitEndpoints())).toEqual(['child1']);
    expect(mutableDevice.has('child1')).toBeTruthy();

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode']);
    expect(device.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'onOff']);

    // Verify child endpoint exists and retains its clusters
    const childEndpoint = mutableDevice.getEndpoint('child1');
    expect(childEndpoint).toBeDefined();
    expect(Array.from(childEndpoint.deviceTypes.values()).map((d) => d.name)).toEqual(['PowerSource']);
    expect(childEndpoint.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'powerSource', 'onOff']);

    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });

  test('should NOT remap child endpoint when duplicate cluster server objects exist', async () => {
    const mutableDevice = new MutableDevice(mockMatterbridge, 'Remap Duplicate ClusterObj');

    mutableDevice.addDeviceTypes('', bridgedNode);
    mutableDevice.addClusterServerObjs('', {
      id: OnOff.id,
      type: OnOffLightingServer,
      options: optionsFor(OnOffLightingServer, { onOff: false }),
    });

    mutableDevice.setFriendlyName('child1', 'Child 1');
    mutableDevice.addDeviceTypes('child1', powerSource);
    mutableDevice.addClusterServerObjs('child1', {
      id: OnOff.id,
      type: OnOffLightingServer,
      options: optionsFor(OnOffLightingServer, { onOff: true }),
    });

    expect(mutableDevice.size()).toBe(2);
    device = mutableDevice.create(true);
    expect(device).toBeDefined();
    expect(mutableDevice.size()).toBe(2); // Remap should be blocked by duplicate cluster server object id
    expect(mutableDevice.getEndpoints().size).toBe(2);
    expect(mutableDevice.getRemappedEndpoints().size).toBe(0);
    expect(mutableDevice.getSplitEndpoints().size).toBe(1);
    expect(Array.from(mutableDevice.getSplitEndpoints())).toEqual(['child1']);
    expect(mutableDevice.has('child1')).toBeTruthy();

    // Verify main endpoint
    expect(Array.from(device.deviceTypes.values()).map((d) => d.name)).toEqual(['BridgedNode']);
    expect(device.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'onOff', 'bridgedDeviceBasicInformation']);

    // Verify child endpoint exists and retains its clusters
    const childEndpoint = mutableDevice.getEndpoint('child1');
    expect(childEndpoint).toBeDefined();
    expect(Array.from(childEndpoint.deviceTypes.values()).map((d) => d.name)).toEqual(['PowerSource']);
    expect(childEndpoint.getAllClusterServerNames()).toEqual(['descriptor', 'matterbridge', 'onOff', 'powerSource']);

    await addDevice(aggregator, device);
    mutableDevice.destroy();
  });
});
