/**
 * @file vitest/module.matter.test.ts
 * @description This file contains the tests for the class HomeAssistantPlatform (Matter integration).
 * @author Luca Liguori
 */

/* oxlint-disable eslint/no-console */
/* oxlint-disable eslint/no-use-before-define */
/* oxlint-disable typescript/non-nullable-type-assertion-style */

/**
 * WARNING!!!
 * The tests in this unit are supposed to run sequentially because they depend on the Matterbridge/Matter state.
 * Is not possible for timing reasons to create and destroy a Matter node each test to keep isolation.
 */

const NAME = 'PlatformMatter';
const MATTER_PORT = 6100;
const MATTER_CREATE_ONLY = true;

import { readFileSync } from 'node:fs';
import path from 'node:path';

import { invokeBehaviorCommand, invokeSubscribeHandler, MatterbridgeEndpoint, occupancySensor } from 'matterbridge';
import { CYAN, db, dn, hk, idn, LogLevel, nf, or, rs, wr } from 'matterbridge/logger';
import { Lifecycle } from 'matterbridge/matter';
import {
  AirQuality,
  BooleanState,
  CarbonDioxideConcentrationMeasurement,
  CarbonMonoxideConcentrationMeasurement,
  ColorControl,
  Descriptor,
  DoorLock,
  ElectricalEnergyMeasurement,
  ElectricalPowerMeasurement,
  FanControl,
  FormaldehydeConcentrationMeasurement,
  IlluminanceMeasurement,
  LevelControl,
  NitrogenDioxideConcentrationMeasurement,
  OccupancySensing,
  OnOff,
  OzoneConcentrationMeasurement,
  Pm1ConcentrationMeasurement,
  Pm10ConcentrationMeasurement,
  Pm25ConcentrationMeasurement,
  PowerSource,
  PressureMeasurement,
  RadonConcentrationMeasurement,
  RelativeHumidityMeasurement,
  RvcCleanMode,
  RvcOperationalState,
  RvcRunMode,
  SmokeCoAlarm,
  TemperatureMeasurement,
  Thermostat,
  TotalVolatileOrganicCompoundsConcentrationMeasurement,
  ValveConfigurationAndControl,
  WindowCovering,
} from 'matterbridge/matter/clusters';
import { flushAsync } from 'matterbridge/test-utils';
import {
  getMoveToColorRequest,
  getMoveToColorTemperatureRequest,
  getMoveToHueAndSaturationRequest,
  getMoveToHueRequest,
  getMoveToLevelRequest,
  getMoveToSaturationRequest,
} from 'matterbridge/test-utils/matter';
import {
  HOMEDIR,
  addDevice,
  aggregator,
  createServerNode,
  createTestEnvironment,
  destroyTestEnvironment,
  flushServerNode,
  log,
  loggerDebugSpy,
  loggerErrorSpy,
  loggerFatalSpy,
  loggerInfoSpy,
  loggerLogSpy,
  loggerWarnSpy,
  server,
  setDebug,
  setupTest,
  startServerNode,
  stopServerNode,
} from 'matterbridge/test-utils/vitest';

import { miredsToKelvin } from '../src/converters.js';
import {
  ColorMode,
  type HassConfig,
  type HassContext,
  type HassDevice,
  type HassEntity,
  type HassLabel,
  type HassServices,
  type HassState,
  HVACAction,
  VacuumEntityFeature,
} from '../src/haTypes.js';
import { HomeAssistant } from '../src/homeAssistant.js';
import type { HomeAssistantPlatform as HomeAssistantPlatformType, HomeAssistantPlatformConfig } from '../src/module.js';
import { MutableDevice } from '../src/mutableDevice.js';

const connectSpy = vi.spyOn(HomeAssistant.prototype, 'connect').mockImplementation(async () => {
  console.log(`Mocked connect`);
  return Promise.resolve('2025.1.0'); // Simulate a successful connection with a version string
});

const closeSpy = vi.spyOn(HomeAssistant.prototype, 'close').mockImplementation(async () => {
  console.log(`Mocked close`);
  return Promise.resolve();
});

const subscribeSpy = vi.spyOn(HomeAssistant.prototype, 'subscribe').mockImplementation(async () => {
  console.log(`Mocked subscribe`);
  return Promise.resolve(1); // Simulate a successful subscription with a subscription ID
});

const fetchDataSpy = vi.spyOn(HomeAssistant.prototype, 'fetchData').mockImplementation(async () => {
  console.log(`Mocked fetchData`);
  return Promise.resolve();
});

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

const { HomeAssistantPlatform } = await import('../src/module.js');

const fetchSpy = vi.spyOn(HomeAssistant.prototype, 'fetch').mockImplementation(async (api: string) => {
  console.log(`Mocked fetchAsync: ${api}`);
  return Promise.resolve();
});

const callServiceSpy = vi
  .spyOn(HomeAssistant.prototype, 'callService')
  .mockImplementation(async (domain: string, service: string, entityId: string, serviceData: Record<string, any> = {}) => {
    console.log(`Mocked callServiceAsync: domain ${domain} service ${service} entityId ${entityId}`);
    return Promise.resolve({ context: {} as HassContext, response: undefined });
  });

const setAttributeSpy = vi.spyOn(MatterbridgeEndpoint.prototype, 'setAttribute');
const updateAttributeSpy = vi.spyOn(MatterbridgeEndpoint.prototype, 'updateAttribute');
const triggerEventSpy = vi.spyOn(MatterbridgeEndpoint.prototype, 'triggerEvent');
const subscribeAttributeSpy = vi.spyOn(MatterbridgeEndpoint.prototype, 'subscribeAttribute');
const addCommandHandlerSpy = vi.spyOn(MatterbridgeEndpoint.prototype, 'addCommandHandler');

const addClusterServerBatteryPowerSourceSpy = vi.spyOn(MutableDevice.prototype, 'addClusterServerBatteryPowerSource');
const addClusterServerBooleanStateSpy = vi.spyOn(MutableDevice.prototype, 'addClusterServerBooleanState');
const addClusterServerSmokeAlarmSmokeCoAlarmSpy = vi.spyOn(MutableDevice.prototype, 'addClusterServerSmokeAlarmSmokeCoAlarm');
const addClusterServerCoAlarmSmokeCoAlarmSpy = vi.spyOn(MutableDevice.prototype, 'addClusterServerCoAlarmSmokeCoAlarm');
const addClusterServerColorTemperatureColorControlSpy = vi.spyOn(MutableDevice.prototype, 'addClusterServerColorTemperatureColorControl');
const addClusterServerColorControlSpy = vi.spyOn(MutableDevice.prototype, 'addClusterServerColorControl');
const addClusterServerAutoModeThermostatSpy = vi.spyOn(MutableDevice.prototype, 'addClusterServerAutoModeThermostat');
const addClusterServerHeatingThermostatSpy = vi.spyOn(MutableDevice.prototype, 'addClusterServerHeatingThermostat');
const addClusterServerCoolingThermostatSpy = vi.spyOn(MutableDevice.prototype, 'addClusterServerCoolingThermostat');
const addVacuumSpy = vi.spyOn(MutableDevice.prototype, 'addVacuum');
const addSelectSpy = vi.spyOn(MutableDevice.prototype, 'addSelect');

MatterbridgeEndpoint.logLevel = LogLevel.DEBUG; // Set the log level for MatterbridgeEndpoint to DEBUG

// Setup the test environment
await setupTest(NAME, false);

describe('Matterbridge ' + NAME, () => {
  let haPlatform: HomeAssistantPlatformType;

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
    matterbridgeVersion: '3.11.0',
    log,
    addBridgedEndpoint: vi.fn(async (pluginName: string, device: MatterbridgeEndpoint) => {
      await addDevice(aggregator, device, 1, 1, 1, 0);
    }),
    removeBridgedEndpoint: vi.fn(async (pluginName: string, device: MatterbridgeEndpoint) => {}),
    removeAllBridgedEndpoints: vi.fn(async (pluginName: string) => {}),
    addVirtualEndpoint: vi.fn(async (pluginName: string, name: string, type: 'light' | 'outlet' | 'switch' | 'mounted_switch', callback: () => Promise<void>) => {}),
  } as any;

  const mockConfig: HomeAssistantPlatformConfig = JSON.parse(readFileSync(path.join('.', 'matterbridge-hass.config.json'), 'utf-8'));
  mockConfig.token = 'long-lived token'; // Replace with a valid long-lived token for actual testing

  beforeAll(async () => {
    // Create the test environment
    await createTestEnvironment();
    // Create the server node and aggregator
    await createServerNode(MATTER_PORT);
  });

  beforeEach(async () => {
    // Clear all mocks
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await setDebug(false);
  });

  afterAll(async () => {
    // Destroy the test environment
    await destroyTestEnvironment();

    // Restore all mocks
    vi.restoreAllMocks();

    // logKeepAlives(log);
  });

  async function cleanup(): Promise<void> {
    // Clean the test environment
    haPlatform.matterbridgeDevices.clear();
    haPlatform.endpointNames.clear();
    haPlatform.batteryVoltageEntities.clear();
    haPlatform.updatingEntities.clear();
    haPlatform.offUpdatedEntities.clear();
    haPlatform.ha.hassDevices.clear();
    haPlatform.ha.hassEntities.clear();
    haPlatform.ha.hassStates.clear();
    for (const device of aggregator.parts) {
      await device.delete();
      await flushAsync(undefined, undefined, 0);
    }
    expect(aggregator.parts.size).toBe(0);

    // Clean the platform environment
    await haPlatform.clearSelect();
    await haPlatform.unregisterAllDevices();

    haPlatform.filterMessages.length = 0;
    haPlatform.filteredDevices = 0;
    haPlatform.filteredEntities = 0;
    haPlatform.unselectedDevices = 0;
    haPlatform.unselectedEntities = 0;
    haPlatform.duplicatedDevices = 0;
    haPlatform.duplicatedEntities = 0;
    haPlatform.longNameDevices = 0;
    haPlatform.longNameEntities = 0;
    haPlatform.failedDevices = 0;
    haPlatform.failedEntities = 0;
  }

  test('create and start the server node', async () => {
    // Start the server node if not in create-only mode
    if (!MATTER_CREATE_ONLY) await startServerNode();
    expect(server).toBeDefined();
    expect(aggregator).toBeDefined();
  });

  it('should initialize the HomeAssistantPlatform', async () => {
    haPlatform = new HomeAssistantPlatform(mockMatterbridge, log, mockConfig);
    expect(haPlatform).toBeDefined();
    // addMatterbridgePlatform(haPlatform);
    // @ts-expect-error - setMatterNode is intentionally private
    haPlatform.setMatterNode?.(
      mockMatterbridge.addBridgedEndpoint,
      mockMatterbridge.removeBridgedEndpoint,
      mockMatterbridge.removeAllBridgedEndpoints,
      mockMatterbridge.addVirtualEndpoint,
    );
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Initializing platform ${haPlatform.config.name}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Platform ${haPlatform.config.name} initialized successfully`);
  });

  it('should call onStart', async () => {
    haPlatform.haSubscriptionId = 1;
    haPlatform.ha.connected = true; // Simulate a connected Home Assistant instance
    haPlatform.ha.hassConfig = {} as HassConfig; // Simulate a Home Assistant configuration
    haPlatform.ha.hassServices = {}; // Simulate a Home Assistant services
    haPlatform.ha.dataFetched = true;

    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Platform ${mockConfig.name} started successfully`);
    expect(haPlatform.matterbridgeDevices.size).toBe(0);
  });

  it('should call onStart and register an Air Quality Sensor device with numeric state', async () => {
    const airQualitySensorDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: 'Air Quality Sensor',
      name_by_user: null,
    } as unknown as HassDevice;
    const airQualitySensorEntity = {
      area_id: null,
      disabled_by: null,
      device_id: airQualitySensorDevice.id,
      entity_category: null,
      entity_id: 'sensor.air_quality_sensor',
      has_entity_name: true,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: null,
      original_name: 'Air Quality Sensor',
    } as unknown as HassEntity;
    const airQualitySensorEntityState = {
      entity_id: airQualitySensorEntity.entity_id,
      state: 200,
      attributes: {
        state_class: 'measurement',
        device_class: 'aqi',
        unit_of_measurement: 'AQI',
        friendly_name: 'Air Quality Sensor',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(airQualitySensorDevice.id, airQualitySensorDevice);
    haPlatform.ha.hassEntities.set(airQualitySensorEntity.entity_id, airQualitySensorEntity);
    haPlatform.ha.hassStates.set(airQualitySensorEntityState.entity_id, airQualitySensorEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(airQualitySensorDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(airQualitySensorDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(0);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    await haPlatform.onConfigure();

    expect(device.getAttribute(AirQuality.id, 'airQuality')).toBe(AirQuality.AirQualityEnum.Moderate);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register an Air Quality Sensor device with text state', async () => {
    const airQualitySensorEnumDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: 'Air Quality Sensor Enum',
      name_by_user: null,
    } as unknown as HassDevice;
    const airQualitySensorEnumEntity = {
      area_id: null,
      device_id: airQualitySensorEnumDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.air_quality_sensor_enum',
      has_entity_name: true,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: null,
      original_name: 'Air Quality Sensor Enum',
    } as unknown as HassEntity;
    const airQualitySensorEnumEntityState = {
      entity_id: airQualitySensorEnumEntity.entity_id,
      state: 'moderate', // Text/enum state instead of numeric
      attributes: {
        state_class: 'measurement',
        device_class: 'aqi',
        friendly_name: 'Air Quality Sensor Enum',
        // Note: no unit_of_measurement for enum states
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(airQualitySensorEnumDevice.id, airQualitySensorEnumDevice);
    haPlatform.ha.hassEntities.set(airQualitySensorEnumEntity.entity_id, airQualitySensorEnumEntity);
    haPlatform.ha.hassStates.set(airQualitySensorEnumEntityState.entity_id, airQualitySensorEnumEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(airQualitySensorEnumDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(airQualitySensorEnumDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(0);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    await haPlatform.onConfigure();

    expect(device.getAttribute(AirQuality.id, 'airQuality')).toBe(AirQuality.AirQualityEnum.Moderate);

    // Test different enum values
    vi.clearAllMocks();
    await haPlatform.updateHandler(airQualitySensorEnumDevice.id, airQualitySensorEnumEntityState.entity_id, airQualitySensorEnumEntityState, {
      ...airQualitySensorEnumEntityState,
      state: 'good',
    });
    expect(setAttributeSpy).toHaveBeenCalledWith(AirQuality.id, 'airQuality', AirQuality.AirQualityEnum.Good, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(airQualitySensorEnumDevice.id, airQualitySensorEnumEntityState.entity_id, airQualitySensorEnumEntityState, {
      ...airQualitySensorEnumEntityState,
      state: 'unhealthy',
    });
    expect(setAttributeSpy).toHaveBeenCalledWith(AirQuality.id, 'airQuality', AirQuality.AirQualityEnum.VeryPoor, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(airQualitySensorEnumDevice.id, airQualitySensorEnumEntityState.entity_id, airQualitySensorEnumEntityState, {
      ...airQualitySensorEnumEntityState,
      state: 'hazardous',
    });
    expect(setAttributeSpy).toHaveBeenCalledWith(AirQuality.id, 'airQuality', AirQuality.AirQualityEnum.ExtremelyPoor, expect.anything());

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register an Air Quality Sensor device with regexp', async () => {
    const airQualitySensorEnumDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: 'Air Quality Sensor RegExp',
      name_by_user: null,
    } as unknown as HassDevice;
    const airQualitySensorEnumEntity = {
      area_id: null,
      device_id: airQualitySensorEnumDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.air_quality_sensor_enum',
      has_entity_name: true,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: null,
      original_name: 'Air Quality Sensor Enum',
    } as unknown as HassEntity;
    const airQualitySensorEnumEntityState = {
      entity_id: airQualitySensorEnumEntity.entity_id,
      state: 'moderate', // Text/enum state instead of numeric
      attributes: {
        friendly_name: 'Air Quality Sensor Enum',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(airQualitySensorEnumDevice.id, airQualitySensorEnumDevice);
    haPlatform.ha.hassEntities.set(airQualitySensorEnumEntity.entity_id, airQualitySensorEnumEntity);
    haPlatform.ha.hassStates.set(airQualitySensorEnumEntityState.entity_id, airQualitySensorEnumEntityState);

    expect((haPlatform as any).createRegexFromConfig()).toBeUndefined();
    expect((haPlatform as any).createRegexFromConfig('')).toBeUndefined();
    expect((haPlatform as any).createRegexFromConfig('sensor.air_quality_sensor_enum')).toEqual(expect.any(RegExp));
    expect((haPlatform as any).createRegexFromConfig('^sensor\\..*_air_quality$')).toEqual(expect.any(RegExp));
    expect((haPlatform as any).createRegexFromConfig('[invalid-regex-pattern')).toBeUndefined(); // Invalid regex with unclosed bracket

    haPlatform.config.airQualityRegex = 'sensor.air_quality_sensor_enum';
    haPlatform.airQualityRegex = new RegExp('sensor.air_quality_sensor_enum');

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(airQualitySensorEnumDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(airQualitySensorEnumDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(0);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    await haPlatform.onConfigure();

    expect(device.getAttribute(AirQuality.id, 'airQuality')).toBe(AirQuality.AirQualityEnum.Moderate);

    // Test different enum values
    vi.clearAllMocks();
    await haPlatform.updateHandler(airQualitySensorEnumDevice.id, airQualitySensorEnumEntityState.entity_id, airQualitySensorEnumEntityState, {
      ...airQualitySensorEnumEntityState,
      state: 'fair',
    });
    expect(setAttributeSpy).toHaveBeenCalledWith(AirQuality.id, 'airQuality', AirQuality.AirQualityEnum.Fair, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(airQualitySensorEnumDevice.id, airQualitySensorEnumEntityState.entity_id, airQualitySensorEnumEntityState, {
      ...airQualitySensorEnumEntityState,
      state: 'poor',
    });
    expect(setAttributeSpy).toHaveBeenCalledWith(AirQuality.id, 'airQuality', AirQuality.AirQualityEnum.Poor, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(airQualitySensorEnumDevice.id, airQualitySensorEnumEntityState.entity_id, airQualitySensorEnumEntityState, {
      ...airQualitySensorEnumEntityState,
      state: 'very_poor',
    });
    expect(setAttributeSpy).toHaveBeenCalledWith(AirQuality.id, 'airQuality', AirQuality.AirQualityEnum.VeryPoor, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(airQualitySensorEnumDevice.id, airQualitySensorEnumEntityState.entity_id, airQualitySensorEnumEntityState, {
      ...airQualitySensorEnumEntityState,
      state: 'extremely_poor',
    });
    expect(setAttributeSpy).toHaveBeenCalledWith(AirQuality.id, 'airQuality', AirQuality.AirQualityEnum.ExtremelyPoor, expect.anything());

    haPlatform.config.airQualityRegex = ''; // Reset the regex configuration
    haPlatform.airQualityRegex = undefined; // Reset the regex

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register an Electrical Sensor device', async () => {
    const electricalSensorDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: 'Electrical Sensor',
      name_by_user: null,
    } as unknown as HassDevice;

    const electricalSensorVoltageEntity = {
      area_id: null,
      device_id: electricalSensorDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.electrical_sensor_voltage',
      has_entity_name: true,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: null,
      original_name: 'Electrical Sensor',
    } as unknown as HassEntity;

    const electricalSensorCurrentEntity = {
      area_id: null,
      device_id: electricalSensorDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.electrical_sensor_current',
      has_entity_name: true,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: null,
      original_name: 'Electrical Sensor Current',
    } as unknown as HassEntity;

    const electricalSensorPowerEntity = {
      area_id: null,
      device_id: electricalSensorDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.electrical_sensor_power',
      has_entity_name: true,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: null,
      original_name: 'Electrical Sensor Power',
    } as unknown as HassEntity;

    const electricalSensorEnergyEntity = {
      area_id: null,
      device_id: electricalSensorDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.electrical_sensor_energy',
      has_entity_name: true,
      id: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
      labels: [],
      name: null,
      original_name: 'Electrical Sensor Energy',
    } as unknown as HassEntity;

    const electricalSensorVoltageEntityState = {
      entity_id: electricalSensorVoltageEntity.entity_id,
      state: 230,
      attributes: {
        state_class: 'measurement',
        device_class: 'voltage',
        unit_of_measurement: 'V',
        friendly_name: 'Electrical Sensor Voltage',
      },
    } as unknown as HassState;

    const electricalSensorCurrentEntityState = {
      entity_id: electricalSensorCurrentEntity.entity_id,
      state: 10,
      attributes: {
        state_class: 'measurement',
        device_class: 'current',
        unit_of_measurement: 'A',
        friendly_name: 'Electrical Sensor Current',
      },
    } as unknown as HassState;

    const electricalSensorPowerEntityState = {
      entity_id: electricalSensorPowerEntity.entity_id,
      state: 23,
      attributes: {
        state_class: 'measurement',
        device_class: 'power',
        unit_of_measurement: 'W',
        friendly_name: 'Electrical Sensor Power',
      },
    } as unknown as HassState;

    const electricalSensorEnergyEntityState = {
      entity_id: electricalSensorEnergyEntity.entity_id,
      state: 100,
      attributes: {
        state_class: 'total_increasing',
        device_class: 'energy',
        unit_of_measurement: 'kWh',
        friendly_name: 'Electrical Sensor Energy',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(electricalSensorDevice.id, electricalSensorDevice);
    haPlatform.ha.hassEntities.set(electricalSensorVoltageEntity.entity_id, electricalSensorVoltageEntity);
    haPlatform.ha.hassEntities.set(electricalSensorCurrentEntity.entity_id, electricalSensorCurrentEntity);
    haPlatform.ha.hassEntities.set(electricalSensorPowerEntity.entity_id, electricalSensorPowerEntity);
    haPlatform.ha.hassEntities.set(electricalSensorEnergyEntity.entity_id, electricalSensorEnergyEntity);
    haPlatform.ha.hassStates.set(electricalSensorVoltageEntityState.entity_id, electricalSensorVoltageEntityState);
    haPlatform.ha.hassStates.set(electricalSensorCurrentEntityState.entity_id, electricalSensorCurrentEntityState);
    haPlatform.ha.hassStates.set(electricalSensorPowerEntityState.entity_id, electricalSensorPowerEntityState);
    haPlatform.ha.hassStates.set(electricalSensorEnergyEntityState.entity_id, electricalSensorEnergyEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(electricalSensorDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(electricalSensorDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(0);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    await haPlatform.onConfigure();

    expect(device.getAttribute(ElectricalPowerMeasurement.id, 'voltage')).toBe(230000);
    expect(device.getAttribute(ElectricalPowerMeasurement.id, 'activeCurrent')).toBe(10000);
    expect(device.getAttribute(ElectricalPowerMeasurement.id, 'activePower')).toBe(23000);
    expect(device.getAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyImported').energy).toBe(100000000);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a PowerSource device', async () => {
    const batteryDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e922f00ee7c',
      labels: [],
      name: 'Temperature with Battery Sensor',
      name_by_user: null,
    } as unknown as HassDevice;

    const batteryTemperatureEntity = {
      area_id: null,
      device_id: batteryDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.temperature',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Battery Temperature Sensor',
    } as unknown as HassEntity;

    const batteryAlertEntity = {
      area_id: null,
      device_id: batteryDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'binary_sensor.battery',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Battery Low Sensor',
    } as unknown as HassEntity;

    const batteryLevelEntity = {
      area_id: null,
      device_id: batteryDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.battery',
      has_entity_name: true,
      id: '0b25a337c543edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Battery Level Sensor',
    } as unknown as HassEntity;

    const batteryVoltageEntity = {
      area_id: null,
      device_id: batteryDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.battery_voltage',
      has_entity_name: true,
      id: '0b25a337c543edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Battery Voltage Sensor',
    } as unknown as HassEntity;

    const batteryAlertEntityState = {
      entity_id: batteryAlertEntity.entity_id,
      state: 'off', // On means low, Off means normal
      attributes: {
        device_class: 'battery',
        friendly_name: 'Battery Alert Sensor',
      },
    } as unknown as HassState;

    const batteryTemperatureEntityState = {
      entity_id: batteryTemperatureEntity.entity_id,
      state: 28.4,
      attributes: {
        state_class: 'measurement',
        device_class: 'temperature',
        friendly_name: 'Battery Temperature Sensor',
      },
    } as unknown as HassState;

    const batteryLevelEntityState = {
      entity_id: batteryLevelEntity.entity_id,
      state: 50,
      attributes: {
        state_class: 'measurement',
        device_class: 'battery',
        friendly_name: 'Battery Percentage Sensor',
      },
    } as unknown as HassState;

    const batteryVoltageEntityState = {
      entity_id: batteryVoltageEntity.entity_id,
      state: 3050,
      attributes: {
        state_class: 'measurement',
        device_class: 'voltage',
        unit_of_measurement: 'mV',
        friendly_name: 'Battery Voltage Sensor',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(batteryDevice.id, batteryDevice);
    haPlatform.ha.hassEntities.set(batteryTemperatureEntity.entity_id, batteryTemperatureEntity);
    haPlatform.ha.hassEntities.set(batteryAlertEntity.entity_id, batteryAlertEntity);
    haPlatform.ha.hassEntities.set(batteryLevelEntity.entity_id, batteryLevelEntity);
    haPlatform.ha.hassEntities.set(batteryVoltageEntity.entity_id, batteryVoltageEntity);
    haPlatform.ha.hassStates.set(batteryTemperatureEntityState.entity_id, batteryTemperatureEntityState);
    haPlatform.ha.hassStates.set(batteryAlertEntityState.entity_id, batteryAlertEntityState);
    haPlatform.ha.hassStates.set(batteryLevelEntityState.entity_id, batteryLevelEntityState);
    haPlatform.ha.hassStates.set(batteryVoltageEntityState.entity_id, batteryVoltageEntityState);

    // setDebug(true);
    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(batteryDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(batteryDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(0);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.getAttribute(PowerSource.id, 'batChargeLevel')).toBe(PowerSource.BatChargeLevel.Ok);
    expect(device.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(200);
    expect(addClusterServerBatteryPowerSourceSpy).toHaveBeenCalledWith('', PowerSource.BatChargeLevel.Ok, 200, false);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${batteryAlertEntityState.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Ok, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batPercentRemaining', 100, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batVoltage', 3050, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(batteryDevice.id, batteryAlertEntityState.entity_id, batteryAlertEntityState, { ...batteryAlertEntityState, state: 'on' }); // On means low, Off means normal
    await haPlatform.updateHandler(batteryDevice.id, batteryLevelEntityState.entity_id, batteryLevelEntityState, { ...batteryLevelEntityState, state: '100' });
    await haPlatform.updateHandler(batteryDevice.id, batteryVoltageEntityState.entity_id, batteryVoltageEntityState, { ...batteryVoltageEntityState, state: '2000' });
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Critical, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batPercentRemaining', 200, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batVoltage', 2000, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(batteryDevice.id, batteryAlertEntityState.entity_id, batteryAlertEntityState, { ...batteryAlertEntityState, state: 'off' }); // On means low, Off means normal
    await haPlatform.updateHandler(batteryDevice.id, batteryLevelEntityState.entity_id, batteryLevelEntityState, { ...batteryLevelEntityState, state: '25' });
    await haPlatform.updateHandler(batteryDevice.id, batteryVoltageEntityState.entity_id, batteryVoltageEntityState, { ...batteryVoltageEntityState, state: '2900' });
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Ok, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batPercentRemaining', 50, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batVoltage', 2900, expect.anything());

    // Clean the test environment
    await cleanup();

    // setDebug(false);
  });

  it('should call onStart and register a PowerSource device with a battery charging entity', async () => {
    const batteryDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e922f00ee7c',
      labels: [],
      name: 'Rechargeable Battery Device',
      name_by_user: null,
    } as unknown as HassDevice;

    const batteryLevelEntity = {
      area_id: null,
      device_id: batteryDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.battery',
      has_entity_name: true,
      id: '0b25a337c543edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Battery Level Sensor',
    } as unknown as HassEntity;

    const batteryTemperatureEntity = {
      area_id: null,
      device_id: batteryDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.temperature',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Battery Temperature Sensor',
    } as unknown as HassEntity;

    const batteryChargingEntity = {
      area_id: null,
      device_id: batteryDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'binary_sensor.battery_charging',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310444ad2b0ad',
      labels: [],
      name: null,
      original_name: 'Battery Charging Sensor',
    } as unknown as HassEntity;

    const batteryLevelEntityState = {
      entity_id: batteryLevelEntity.entity_id,
      state: 50,
      attributes: {
        state_class: 'measurement',
        device_class: 'battery',
        friendly_name: 'Battery Percentage Sensor',
      },
    } as unknown as HassState;

    const batteryTemperatureEntityState = {
      entity_id: batteryTemperatureEntity.entity_id,
      state: 28.4,
      attributes: {
        state_class: 'measurement',
        device_class: 'temperature',
        friendly_name: 'Battery Temperature Sensor',
      },
    } as unknown as HassState;

    const batteryChargingEntityState = {
      entity_id: batteryChargingEntity.entity_id,
      state: 'on', // On means charging, Off means not charging
      attributes: {
        device_class: 'battery_charging',
        friendly_name: 'Battery Charging Sensor',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(batteryDevice.id, batteryDevice);
    haPlatform.ha.hassEntities.set(batteryLevelEntity.entity_id, batteryLevelEntity);
    haPlatform.ha.hassEntities.set(batteryChargingEntity.entity_id, batteryChargingEntity);
    haPlatform.ha.hassEntities.set(batteryTemperatureEntity.entity_id, batteryTemperatureEntity);
    haPlatform.ha.hassStates.set(batteryTemperatureEntityState.entity_id, batteryTemperatureEntityState);
    haPlatform.ha.hassStates.set(batteryLevelEntityState.entity_id, batteryLevelEntityState);
    haPlatform.ha.hassStates.set(batteryChargingEntityState.entity_id, batteryChargingEntityState);

    await haPlatform.onStart('Test reason');
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    device = haPlatform.matterbridgeDevices.get(batteryDevice.id) as MatterbridgeEndpoint;
    expect(device).toBeDefined();
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(addClusterServerBatteryPowerSourceSpy).toHaveBeenCalledWith('', PowerSource.BatChargeLevel.Ok, 200, true);
    expect(device.getAttribute(PowerSource.id, 'batChargeState')).toBe(PowerSource.BatChargeState.Unknown);
    expect(device.getAttribute(PowerSource.id, 'batFunctionalWhileCharging')).toBe(true);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batChargeState', PowerSource.BatChargeState.IsCharging, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batPercentRemaining', 100, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(batteryDevice.id, batteryChargingEntityState.entity_id, batteryChargingEntityState, { ...batteryChargingEntityState, state: 'off' });
    expect(setAttributeSpy).toHaveBeenCalledWith(PowerSource.id, 'batChargeState', PowerSource.BatChargeState.IsNotCharging, expect.anything());
    expect(device.getAttribute(PowerSource.id, 'batChargeState')).toBe(PowerSource.BatChargeState.IsNotCharging);

    // Clean the test environment
    await cleanup();
  });

  it.each(['battery', 'battery_charging'])('should update battery voltage when the voltage entity precedes the %s entity', async (deviceClass) => {
    const batteryDevice = {
      id: 'd80898f83188759ed7329e922f00ee7c',
      name: 'Battery Voltage Device',
    } as unknown as HassDevice;
    const voltageEntity = {
      entity_id: 'sensor.battery_voltage',
      device_id: batteryDevice.id,
    } as unknown as HassEntity;
    const batteryEntity = {
      entity_id: deviceClass === 'battery' ? 'sensor.battery' : 'binary_sensor.battery_charging',
      device_id: batteryDevice.id,
    } as unknown as HassEntity;
    const temperatureEntity = {
      entity_id: 'sensor.temperature',
      device_id: batteryDevice.id,
    } as unknown as HassEntity;
    const voltageState = {
      entity_id: voltageEntity.entity_id,
      state: '3.7',
      attributes: { state_class: 'measurement', device_class: 'voltage', unit_of_measurement: 'V' },
    } as unknown as HassState;
    const batteryState = {
      entity_id: batteryEntity.entity_id,
      state: deviceClass === 'battery' ? '50' : 'on',
      attributes: { state_class: 'measurement', device_class: deviceClass },
    } as unknown as HassState;
    const temperatureState = {
      entity_id: temperatureEntity.entity_id,
      state: '20',
      attributes: { state_class: 'measurement', device_class: 'temperature', unit_of_measurement: '°C' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(batteryDevice.id, batteryDevice);
    for (const entity of [voltageEntity, batteryEntity, temperatureEntity]) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of [voltageState, batteryState, temperatureState]) haPlatform.ha.hassStates.set(state.entity_id, state);

    try {
      await haPlatform.onStart('Test reason');
      const endpoint = haPlatform.matterbridgeDevices.get(batteryDevice.id);
      expect(endpoint).toBeDefined();
      await haPlatform.onConfigure();
      expect(endpoint?.getAttribute(PowerSource.id, 'batVoltage')).toBe(3700);

      await haPlatform.updateHandler(batteryDevice.id, voltageEntity.entity_id, voltageState, { ...voltageState, state: '3.8' });
      expect(endpoint?.getAttribute(PowerSource.id, 'batVoltage')).toBe(3800);
    } finally {
      await cleanup();
    }
  });

  it('should ignore a battery device class outside sensor domains', async () => {
    const batteryDevice = { id: 'd80898f83188759ed7329e922f00ee7c', name: 'Non Battery Device' } as unknown as HassDevice;
    const unrelatedEntity = { entity_id: 'update.battery', device_id: batteryDevice.id } as unknown as HassEntity;
    const temperatureEntity = { entity_id: 'sensor.temperature', device_id: batteryDevice.id } as unknown as HassEntity;
    const unrelatedState = {
      entity_id: unrelatedEntity.entity_id,
      state: 'off',
      attributes: { device_class: 'battery' },
    } as unknown as HassState;
    const temperatureState = {
      entity_id: temperatureEntity.entity_id,
      state: '20',
      attributes: { state_class: 'measurement', device_class: 'temperature', unit_of_measurement: '°C' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(batteryDevice.id, batteryDevice);
    for (const entity of [unrelatedEntity, temperatureEntity]) haPlatform.ha.hassEntities.set(entity.entity_id, entity);
    for (const state of [unrelatedState, temperatureState]) haPlatform.ha.hassStates.set(state.entity_id, state);

    try {
      await haPlatform.onStart('Test reason');
      expect(haPlatform.matterbridgeDevices.has(batteryDevice.id)).toBe(true);
      expect(addClusterServerBatteryPowerSourceSpy).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });

  it('should call onStart and register a double Switch device', async () => {
    const switchDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e922f00ee7c',
      labels: [],
      name: 'Double Switch',
      name_by_user: null,
    } as unknown as HassDevice;

    const switch1Entity = {
      area_id: null,
      device_id: switchDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.switch1',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Switch 1',
    } as unknown as HassEntity;

    const switch1EnergyEntity = {
      area_id: null,
      device_id: switchDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.switch1_energy',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Switch 1 Energy',
    } as unknown as HassEntity;

    const switch2Entity = {
      area_id: null,
      device_id: switchDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.switch2',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Switch 2',
    } as unknown as HassEntity;

    const switch2EnergyEntity = {
      area_id: null,
      device_id: switchDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'sensor.switch2_energy',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310444ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Switch 2 Energy',
    } as unknown as HassEntity;

    const switch1State = {
      entity_id: switch1Entity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch 1',
      },
    } as unknown as HassState;

    const switch1EnergyState = {
      entity_id: switch1EnergyEntity.entity_id,
      state: 1000,
      attributes: {
        state_class: 'total_increasing',
        device_class: 'energy',
        friendly_name: 'Switch 1 Energy',
      },
    } as unknown as HassState;

    const switch2State = {
      entity_id: switch2Entity.entity_id,
      state: 'off',
      attributes: {
        friendly_name: 'Switch 2',
      },
    } as unknown as HassState;

    const switch2EnergyState = {
      entity_id: switch2EnergyEntity.entity_id,
      state: 1000,
      attributes: {
        state_class: 'total_increasing',
        device_class: 'energy',
        friendly_name: 'Switch 2 Energy',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(switchDevice.id, switchDevice);
    haPlatform.ha.hassEntities.set(switch1Entity.entity_id, switch1Entity);
    haPlatform.ha.hassEntities.set(switch2Entity.entity_id, switch2Entity);
    haPlatform.ha.hassEntities.set(switch1EnergyEntity.entity_id, switch1EnergyEntity);
    haPlatform.ha.hassEntities.set(switch2EnergyEntity.entity_id, switch2EnergyEntity);
    haPlatform.ha.hassStates.set(switch1State.entity_id, switch1State);
    haPlatform.ha.hassStates.set(switch2State.entity_id, switch2State);
    haPlatform.ha.hassStates.set(switch1EnergyState.entity_id, switch1EnergyState);
    haPlatform.ha.hassStates.set(switch2EnergyState.entity_id, switch2EnergyState);

    // setDebug(true);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(switchDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(switchDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(haPlatform.batteryVoltageEntities.size).toBe(0);
    expect(haPlatform.endpointNames.size).toBe(4);

    const child1 = device?.getChildEndpointById(switch1Entity.entity_id.replace('.', ''));
    expect(child1).toBeDefined();
    if (!child1) return;
    await child1.construction.ready;
    expect(child1.construction.status).toBe(Lifecycle.Status.Active);

    const child2 = device?.getChildEndpointById(switch2Entity.entity_id.replace('.', ''));
    expect(child2).toBeDefined();
    if (!child2) return;
    await child2.construction.ready;
    expect(child2.construction.status).toBe(Lifecycle.Status.Active);

    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(6);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(child1.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(child2.getAttribute(OnOff.id, 'onOff')).toBe(false);
    // The two OnOffPlugInUnit siblings get a Common Number tag labeled with the friendly name (Matter 1.6.1)
    expect(child1.getAttribute(Descriptor.id, 'tagList')).toEqual([{ mfgCode: null, namespaceId: 0x07, tag: 1, label: 'Switch 1' }]);
    expect(child2.getAttribute(Descriptor.id, 'tagList')).toEqual([{ mfgCode: null, namespaceId: 0x07, tag: 2, label: 'Switch 2' }]);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${switch1State.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledTimes(2);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', false, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(switchDevice.id, switch1Entity.entity_id, switch1State, { ...switch1State, state: 'on' }); // On means low, Off means normal
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(switchDevice.id, switch2Entity.entity_id, switch2State, { ...switch2State, state: 'on' }); // On means low, Off means normal
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());

    await invokeBehaviorCommand(child1, 'onOff', 'on');
    expect(child1.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(switch1Entity.entity_id.split('.')[0], 'turn_on', switch1Entity.entity_id, undefined);

    await invokeBehaviorCommand(child1, 'onOff', 'off');
    expect(child1.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(switch1Entity.entity_id.split('.')[0], 'turn_off', switch1Entity.entity_id, undefined);

    await invokeBehaviorCommand(child1, 'onOff', 'toggle');
    expect(child1.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(switch1Entity.entity_id.split('.')[0], 'toggle', switch1Entity.entity_id, undefined);

    await invokeBehaviorCommand(child2, 'onOff', 'on');
    expect(child2.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(switch2Entity.entity_id.split('.')[0], 'turn_on', switch2Entity.entity_id, undefined);

    await invokeBehaviorCommand(child2, 'onOff', 'off');
    expect(child2.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(switch2Entity.entity_id.split('.')[0], 'turn_off', switch2Entity.entity_id, undefined);

    await invokeBehaviorCommand(child2, 'onOff', 'toggle');
    expect(child2.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(switch2Entity.entity_id.split('.')[0], 'toggle', switch2Entity.entity_id, undefined);

    // Clean the test environment
    await cleanup();

    // setDebug(false);
  });

  it('should call onStart and register a Switch device', async () => {
    const switchDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee6a',
      labels: [],
      name: 'Switch',
      name_by_user: null,
    } as unknown as HassDevice;

    const switchEntity = {
      area_id: null,
      device_id: switchDevice.id,
      disabled_by: null,
      entity_category: null,
      entity_id: 'switch.switch',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0aa',
      labels: [],
      name: null,
      original_name: 'Switch',
    } as unknown as HassEntity;

    const switchState = {
      entity_id: switchEntity.entity_id,
      state: 'on',
      attributes: { device_class: 'outlet', friendly_name: 'Switch Switch' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(switchDevice.id, switchDevice);
    haPlatform.ha.hassEntities.set(switchEntity.entity_id, switchEntity);
    haPlatform.ha.hassStates.set(switchState.entity_id, switchState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(switchDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(switchDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(3);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${switchEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(switchDevice.id, switchEntity.entity_id, switchState, { ...switchState, state: 'off' });
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', false, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(device.getAttribute(OnOff.id, 'onOff', device.log)).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(switchEntity.entity_id.split('.')[0], 'turn_on', switchEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(device.getAttribute(OnOff.id, 'onOff', device.log)).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(switchEntity.entity_id.split('.')[0], 'turn_off', switchEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'toggle');
    expect(device.getAttribute(OnOff.id, 'onOff', device.log)).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(switchEntity.entity_id.split('.')[0], 'toggle', switchEntity.entity_id, undefined);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Valve device', async () => {
    const valveDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee6a',
      labels: [],
      name: 'Valve',
      name_by_user: null,
    } as unknown as HassDevice;

    const valveEntity = {
      area_id: null,
      device_id: valveDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'valve.valve',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0aa',
      labels: [],
      name: null,
      original_name: 'Valve',
    } as unknown as HassEntity;

    const valveState = {
      entity_id: valveEntity.entity_id,
      state: 'open',
      attributes: { current_position: 50, friendly_name: 'Valve Valve' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(valveDevice.id, valveDevice);
    haPlatform.ha.hassEntities.set(valveEntity.entity_id, valveEntity);
    haPlatform.ha.hassStates.set(valveState.entity_id, valveState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(valveDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(valveDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(2);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${valveEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(ValveConfigurationAndControl.id, 'currentState', ValveConfigurationAndControl.ValveState.Open, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(ValveConfigurationAndControl.id, 'currentLevel', 50, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(valveDevice.id, valveEntity.entity_id, valveState, { ...valveState, state: 'closing' });
    expect(setAttributeSpy).toHaveBeenCalledWith(ValveConfigurationAndControl.id, 'currentState', ValveConfigurationAndControl.ValveState.Transitioning, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(ValveConfigurationAndControl.id, 'currentLevel', 50, expect.anything());
    expect(device.getAttribute(ValveConfigurationAndControl.id, 'currentState')).toBe(ValveConfigurationAndControl.ValveState.Transitioning);
    expect(device.getAttribute(ValveConfigurationAndControl.id, 'currentLevel')).toBe(50);

    vi.clearAllMocks();
    // @ts-expect-error type mismatch
    await haPlatform.updateHandler(valveDevice.id, valveEntity.entity_id, valveState, { ...valveState, state: 'closed', attributes: { current_position: 0 } });
    expect(setAttributeSpy).toHaveBeenCalledWith(ValveConfigurationAndControl.id, 'currentState', ValveConfigurationAndControl.ValveState.Closed, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(ValveConfigurationAndControl.id, 'currentLevel', 0, expect.anything());
    expect(device.getAttribute(ValveConfigurationAndControl.id, 'currentState')).toBe(ValveConfigurationAndControl.ValveState.Closed);
    expect(device.getAttribute(ValveConfigurationAndControl.id, 'currentLevel')).toBe(0);

    await invokeBehaviorCommand(device, 'ValveConfigurationAndControl', 'open', { targetLevel: 100 });
    // The new server update with timer so the expectation is removed: expect(device.getAttribute(ValveConfigurationAndControl.id, 'currentState')).toBe(ValveConfigurationAndControl.ValveState.Open);
    expect(callServiceSpy).toHaveBeenCalledWith(valveEntity.entity_id.split('.')[0], 'set_valve_position', valveEntity.entity_id, { position: 100 });

    await invokeBehaviorCommand(device, 'ValveConfigurationAndControl', 'close');
    // The new server update with timer so the expectation is removed: expect(device.getAttribute(ValveConfigurationAndControl.id, 'currentState')).toBe(ValveConfigurationAndControl.ValveState.Closed);
    expect(callServiceSpy).toHaveBeenCalledWith(valveEntity.entity_id.split('.')[0], 'close_valve', valveEntity.entity_id, undefined);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a lift Cover device', async () => {
    const coverDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      labels: [],
      name: 'Roller Shutter',
      name_by_user: null,
    } as unknown as HassDevice;

    const coverEntity = {
      area_id: null,
      device_id: coverDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'cover.roller_shutter',
      has_entity_name: true,
      id: '1a2b3c4d5e6f708192a3b4c5d6e7f801',
      labels: [],
      name: null,
      original_name: 'Roller Shutter',
    } as unknown as HassEntity;

    const coverState = {
      entity_id: coverEntity.entity_id,
      state: 'open',
      attributes: { current_position: 100, supported_features: 15, friendly_name: 'Roller Shutter' }, // OPEN | CLOSE | SET_POSITION | STOP
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(coverDevice.id, coverDevice);
    haPlatform.ha.hassEntities.set(coverEntity.entity_id, coverEntity);
    haPlatform.ha.hassStates.set(coverState.entity_id, coverState);

    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    device = haPlatform.matterbridgeDevices.get(coverDevice.id) as MatterbridgeEndpoint;
    expect(device).toBeDefined();
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(device.hasAttributeServer(WindowCovering, 'currentPositionLiftPercent100ths')).toBe(true);
    expect(device.hasAttributeServer(WindowCovering, 'currentPositionTiltPercent100ths')).toBe(false);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${coverEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(WindowCovering.id, 'currentPositionLiftPercent100ths', 0, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(WindowCovering.id, 'targetPositionLiftPercent100ths', 0, expect.anything());

    vi.clearAllMocks();
    const closingState = { ...coverState, state: 'closing', attributes: { ...coverState.attributes, current_position: 25 } };
    await haPlatform.updateHandler(coverDevice.id, coverEntity.entity_id, coverState, closingState);
    expect(device.getAttribute(WindowCovering.id, 'operationalStatus')).toEqual({
      global: WindowCovering.MovementStatus.Closing,
      lift: WindowCovering.MovementStatus.Closing,
      tilt: WindowCovering.MovementStatus.Stopped,
    });
    expect(device.getAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths')).toBe(7500);

    vi.clearAllMocks();
    await haPlatform.updateHandler(coverDevice.id, coverEntity.entity_id, closingState, {
      ...coverState,
      state: 'closed',
      attributes: { ...coverState.attributes, current_position: 0 },
    });
    expect(device.getAttribute(WindowCovering.id, 'operationalStatus')).toEqual({
      global: WindowCovering.MovementStatus.Stopped,
      lift: WindowCovering.MovementStatus.Stopped,
      tilt: WindowCovering.MovementStatus.Stopped,
    });
    expect(device.getAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths')).toBe(10000);

    await invokeBehaviorCommand(device, 'WindowCovering', 'upOrOpen');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'open_cover', coverEntity.entity_id, undefined);

    await invokeBehaviorCommand(device, 'WindowCovering', 'downOrClose');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'close_cover', coverEntity.entity_id, undefined);

    await invokeBehaviorCommand(device, 'WindowCovering', 'stopMotion');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'stop_cover', coverEntity.entity_id, undefined);

    await invokeBehaviorCommand(device, 'WindowCovering', 'goToLiftPercentage', { liftPercent100thsValue: 3000 });
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'set_cover_position', coverEntity.entity_id, { position: 70 });

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a lift and tilt Cover device', async () => {
    const coverDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'b2c3d4e5f60718293a4b5c6d7e8f90a1',
      labels: [],
      name: 'Venetian Blind',
      name_by_user: null,
    } as unknown as HassDevice;

    const coverEntity = {
      area_id: null,
      device_id: coverDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'cover.venetian_blind',
      has_entity_name: true,
      id: '2b3c4d5e6f708192a3b4c5d6e7f8011a',
      labels: [],
      name: null,
      original_name: 'Venetian Blind',
    } as unknown as HassEntity;

    const coverState = {
      entity_id: coverEntity.entity_id,
      state: 'open',
      attributes: { current_position: 100, current_tilt_position: 50, supported_features: 255, friendly_name: 'Venetian Blind' }, // OPEN | CLOSE | SET_POSITION | STOP | OPEN_TILT | CLOSE_TILT | STOP_TILT | SET_TILT_POSITION
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(coverDevice.id, coverDevice);
    haPlatform.ha.hassEntities.set(coverEntity.entity_id, coverEntity);
    haPlatform.ha.hassStates.set(coverState.entity_id, coverState);

    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    device = haPlatform.matterbridgeDevices.get(coverDevice.id) as MatterbridgeEndpoint;
    expect(device).toBeDefined();
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(device.hasAttributeServer(WindowCovering, 'currentPositionLiftPercent100ths')).toBe(true);
    expect(device.hasAttributeServer(WindowCovering, 'currentPositionTiltPercent100ths')).toBe(true);
    expect(device.getAttribute(WindowCovering.id, 'type')).toBe(WindowCovering.WindowCoveringType.TiltBlindLift);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${coverEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(WindowCovering.id, 'currentPositionLiftPercent100ths', 0, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(WindowCovering.id, 'currentPositionTiltPercent100ths', 5000, expect.anything());

    vi.clearAllMocks();
    const closingState = { ...coverState, state: 'closing', attributes: { ...coverState.attributes, current_position: 40, current_tilt_position: 20 } };
    await haPlatform.updateHandler(coverDevice.id, coverEntity.entity_id, coverState, closingState);
    expect(device.getAttribute(WindowCovering.id, 'operationalStatus')).toEqual({
      global: WindowCovering.MovementStatus.Closing,
      lift: WindowCovering.MovementStatus.Closing,
      tilt: WindowCovering.MovementStatus.Stopped,
    });
    expect(device.getAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths')).toBe(6000);
    expect(device.getAttribute(WindowCovering.id, 'currentPositionTiltPercent100ths')).toBe(8000);

    vi.clearAllMocks();
    await haPlatform.updateHandler(coverDevice.id, coverEntity.entity_id, closingState, {
      ...coverState,
      state: 'closed',
      attributes: { ...coverState.attributes, current_position: 0, current_tilt_position: 0 },
    });
    expect(device.getAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths')).toBe(10000);
    expect(device.getAttribute(WindowCovering.id, 'currentPositionTiltPercent100ths')).toBe(10000);

    await invokeBehaviorCommand(device, 'WindowCovering', 'upOrOpen');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'open_cover', coverEntity.entity_id, undefined);

    await invokeBehaviorCommand(device, 'WindowCovering', 'downOrClose');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'close_cover', coverEntity.entity_id, undefined);

    await invokeBehaviorCommand(device, 'WindowCovering', 'goToLiftPercentage', { liftPercent100thsValue: 3000 });
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'set_cover_position', coverEntity.entity_id, { position: 70 });

    await invokeBehaviorCommand(device, 'WindowCovering', 'goToTiltPercentage', { tiltPercent100thsValue: 2500 });
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'set_cover_tilt_position', coverEntity.entity_id, { tilt_position: 75 });

    await invokeBehaviorCommand(device, 'WindowCovering', 'goToTiltPercentage', { tiltPercent100thsValue: 0 });
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'open_cover_tilt', coverEntity.entity_id);

    await invokeBehaviorCommand(device, 'WindowCovering', 'goToTiltPercentage', { tiltPercent100thsValue: 10000 });
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'close_cover_tilt', coverEntity.entity_id);

    // The tilt is moving (target different from current) so stopMotion stops also the tilt
    await device.setAttribute(WindowCovering.id, 'targetPositionTiltPercent100ths', 2000);
    await device.setAttribute(WindowCovering.id, 'currentPositionTiltPercent100ths', 5000);
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'WindowCovering', 'stopMotion');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'stop_cover_tilt', coverEntity.entity_id);
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'stop_cover', coverEntity.entity_id, undefined);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a tilt Cover device', async () => {
    const coverDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'c3d4e5f60718293a4b5c6d7e8f90a1b2',
      labels: [],
      name: 'Tilt Blind',
      name_by_user: null,
    } as unknown as HassDevice;

    const coverEntity = {
      area_id: null,
      device_id: coverDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'cover.tilt_blind',
      has_entity_name: true,
      id: '3c4d5e6f708192a3b4c5d6e7f8011a2b',
      labels: [],
      name: null,
      original_name: 'Tilt Blind',
    } as unknown as HassEntity;

    const coverState = {
      entity_id: coverEntity.entity_id,
      state: 'open',
      attributes: { current_tilt_position: 30, supported_features: 240, friendly_name: 'Tilt Blind' }, // OPEN_TILT | CLOSE_TILT | STOP_TILT | SET_TILT_POSITION
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(coverDevice.id, coverDevice);
    haPlatform.ha.hassEntities.set(coverEntity.entity_id, coverEntity);
    haPlatform.ha.hassStates.set(coverState.entity_id, coverState);

    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    device = haPlatform.matterbridgeDevices.get(coverDevice.id) as MatterbridgeEndpoint;
    expect(device).toBeDefined();
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(device.hasAttributeServer(WindowCovering, 'currentPositionLiftPercent100ths')).toBe(false);
    expect(device.hasAttributeServer(WindowCovering, 'currentPositionTiltPercent100ths')).toBe(true);
    expect(device.getAttribute(WindowCovering.id, 'type')).toBe(WindowCovering.WindowCoveringType.TiltBlindTiltOnly);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${coverEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(WindowCovering.id, 'currentPositionTiltPercent100ths', 7000, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(WindowCovering.id, 'targetPositionTiltPercent100ths', 7000, expect.anything());

    vi.clearAllMocks();
    const openingState = { ...coverState, state: 'opening', attributes: { ...coverState.attributes, current_tilt_position: 60 } };
    await haPlatform.updateHandler(coverDevice.id, coverEntity.entity_id, coverState, openingState);
    expect(device.getAttribute(WindowCovering.id, 'operationalStatus')).toEqual({ global: WindowCovering.MovementStatus.Opening, tilt: WindowCovering.MovementStatus.Opening });
    expect(device.getAttribute(WindowCovering.id, 'currentPositionTiltPercent100ths')).toBe(4000);

    vi.clearAllMocks();
    await haPlatform.updateHandler(coverDevice.id, coverEntity.entity_id, openingState, {
      ...coverState,
      state: 'closed',
      attributes: { ...coverState.attributes, current_tilt_position: 0 },
    });
    expect(device.getAttribute(WindowCovering.id, 'operationalStatus')).toEqual({ global: WindowCovering.MovementStatus.Stopped, tilt: WindowCovering.MovementStatus.Stopped });
    expect(device.getAttribute(WindowCovering.id, 'currentPositionTiltPercent100ths')).toBe(10000);

    await invokeBehaviorCommand(device, 'WindowCovering', 'upOrOpen');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'open_cover_tilt', coverEntity.entity_id);

    await invokeBehaviorCommand(device, 'WindowCovering', 'downOrClose');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'close_cover_tilt', coverEntity.entity_id);

    await invokeBehaviorCommand(device, 'WindowCovering', 'stopMotion');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'stop_cover_tilt', coverEntity.entity_id);

    await invokeBehaviorCommand(device, 'WindowCovering', 'goToTiltPercentage', { tiltPercent100thsValue: 4000 });
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'set_cover_tilt_position', coverEntity.entity_id, { tilt_position: 60 });

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Cover device without position', async () => {
    const coverDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd4e5f60718293a4b5c6d7e8f90a1b2c3',
      labels: [],
      name: 'Garage Door',
      name_by_user: null,
    } as unknown as HassDevice;

    const coverEntity = {
      area_id: null,
      device_id: coverDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'cover.garage_door',
      has_entity_name: true,
      id: '4d5e6f708192a3b4c5d6e7f8011a2b3c',
      labels: [],
      name: null,
      original_name: 'Garage Door',
    } as unknown as HassEntity;

    const coverState = {
      entity_id: coverEntity.entity_id,
      state: 'closed',
      attributes: { device_class: 'garage', supported_features: 3, friendly_name: 'Garage Door' }, // OPEN | CLOSE
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(coverDevice.id, coverDevice);
    haPlatform.ha.hassEntities.set(coverEntity.entity_id, coverEntity);
    haPlatform.ha.hassStates.set(coverState.entity_id, coverState);

    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    device = haPlatform.matterbridgeDevices.get(coverDevice.id) as MatterbridgeEndpoint;
    expect(device).toBeDefined();
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(device.hasAttributeServer(WindowCovering, 'currentPositionLiftPercent100ths')).toBe(true);
    expect(device.hasAttributeServer(WindowCovering, 'currentPositionTiltPercent100ths')).toBe(false);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${coverEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(WindowCovering, 'currentPositionLiftPercent100ths', 10000, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(WindowCovering, 'targetPositionLiftPercent100ths', 10000, expect.anything());

    vi.clearAllMocks();
    const openingState = { ...coverState, state: 'opening' };
    await haPlatform.updateHandler(coverDevice.id, coverEntity.entity_id, coverState, openingState);
    expect(device.getAttribute(WindowCovering.id, 'operationalStatus')).toEqual({
      global: WindowCovering.MovementStatus.Opening,
      lift: WindowCovering.MovementStatus.Opening,
      tilt: WindowCovering.MovementStatus.Stopped,
    });
    expect(device.getAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths')).toBe(10000);

    vi.clearAllMocks();
    await haPlatform.updateHandler(coverDevice.id, coverEntity.entity_id, openingState, { ...coverState, state: 'open' });
    expect(device.getAttribute(WindowCovering.id, 'operationalStatus')).toEqual({
      global: WindowCovering.MovementStatus.Stopped,
      lift: WindowCovering.MovementStatus.Stopped,
      tilt: WindowCovering.MovementStatus.Stopped,
    });
    expect(device.getAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths')).toBe(0);
    expect(device.getAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths')).toBe(0);

    await invokeBehaviorCommand(device, 'WindowCovering', 'upOrOpen');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'open_cover', coverEntity.entity_id, undefined);

    await invokeBehaviorCommand(device, 'WindowCovering', 'downOrClose');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'close_cover', coverEntity.entity_id, undefined);

    await invokeBehaviorCommand(device, 'WindowCovering', 'stopMotion');
    expect(callServiceSpy).toHaveBeenCalledWith(coverEntity.entity_id.split('.')[0], 'stop_cover', coverEntity.entity_id, undefined);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Vacuum device', async () => {
    haPlatform.config.enableServerRvc = true;
    const vacuumDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee6a',
      labels: [],
      name: 'Vacuum',
      name_by_user: null,
    } as unknown as HassDevice;

    const vacuumEntity = {
      area_id: null,
      device_id: vacuumDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'vacuum.vacuum',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0aa',
      labels: [],
      name: null,
      original_name: 'Vacuum',
    } as unknown as HassEntity;

    const vacuumState = {
      entity_id: vacuumEntity.entity_id,
      state: 'docked',
      attributes: { friendly_name: 'Vacuum', supported_features: VacuumEntityFeature.LOCATE + VacuumEntityFeature.RETURN_HOME },
    } as unknown as HassState;

    const sensorEntity = {
      area_id: null,
      device_id: vacuumDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'binary_sensor.vacuum',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0aa',
      labels: [],
      name: null,
      original_name: 'Vacuum Binary Sensor',
    } as unknown as HassEntity;

    const sensorState = {
      entity_id: sensorEntity.entity_id,
      state: 'off',
      attributes: { device_class: 'door', friendly_name: 'Vacuum Binary Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(vacuumDevice.id, vacuumDevice);
    haPlatform.ha.hassEntities.set(vacuumEntity.entity_id, vacuumEntity);
    haPlatform.ha.hassStates.set(vacuumState.entity_id, vacuumState);
    haPlatform.ha.hassEntities.set(sensorEntity.entity_id, sensorEntity);
    haPlatform.ha.hassStates.set(sensorState.entity_id, sensorState);

    // setDebug(true);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(vacuumDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(vacuumDevice.id) as MatterbridgeEndpoint;
    expect(device.mode).toBe('server');
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.hasClusterServer(RvcRunMode.id)).toBeTruthy();
    expect(device.hasClusterServer(RvcOperationalState.id)).toBeTruthy();
    expect(device.hasClusterServer(RvcCleanMode.id)).toBeFalsy();
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();

    expect(loggerInfoSpy).toHaveBeenCalledWith(`Creating device ${idn}${vacuumDevice.name}${rs}${nf} id ${CYAN}${vacuumDevice.id}${nf}...`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(
      `Creating endpoint ${CYAN}${vacuumEntity.entity_id}${db} for device ${idn}${vacuumDevice.name}${rs}${db} id ${CYAN}${vacuumDevice.id}${db}...`,
    );
    expect(loggerWarnSpy).toHaveBeenCalledWith(expect.stringContaining(`has more entities with enabled server RVC`));
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(5);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    // The implementation has RvcRunMode currentMode 1 = Idle 2 = Cleaning

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${vacuumEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcRunMode.id, 'currentMode', 1, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcOperationalState.id, 'operationalState', RvcOperationalState.OperationalState.Docked, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(vacuumDevice.id, vacuumEntity.entity_id, vacuumState, { ...vacuumState, state: 'idle' });
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcRunMode.id, 'currentMode', 1, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcOperationalState.id, 'operationalState', RvcOperationalState.OperationalState.Stopped, expect.anything());
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(1);
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.Stopped);

    vi.clearAllMocks();
    await haPlatform.updateHandler(vacuumDevice.id, vacuumEntity.entity_id, vacuumState, { ...vacuumState, state: 'cleaning' });
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcRunMode.id, 'currentMode', 2, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcOperationalState.id, 'operationalState', RvcOperationalState.OperationalState.Running, expect.anything());
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(2);
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.Running);

    vi.clearAllMocks();
    await haPlatform.updateHandler(vacuumDevice.id, vacuumEntity.entity_id, vacuumState, { ...vacuumState, state: 'paused' });
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcRunMode.id, 'currentMode', 1, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcOperationalState.id, 'operationalState', RvcOperationalState.OperationalState.Paused, expect.anything());
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(1);
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.Paused);

    vi.clearAllMocks();
    await haPlatform.updateHandler(vacuumDevice.id, vacuumEntity.entity_id, vacuumState, { ...vacuumState, state: 'returning' });
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcRunMode.id, 'currentMode', 1, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcOperationalState.id, 'operationalState', RvcOperationalState.OperationalState.SeekingCharger, expect.anything());
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(1);
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.SeekingCharger);

    vi.clearAllMocks();
    await haPlatform.updateHandler(vacuumDevice.id, vacuumEntity.entity_id, vacuumState, { ...vacuumState, state: 'docked' });
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcRunMode.id, 'currentMode', 1, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(RvcOperationalState.id, 'operationalState', RvcOperationalState.OperationalState.Docked, expect.anything());
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(1);
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.Docked);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'RvcRunMode', 'changeToMode', { newMode: 2 });
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(2);
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.Running);
    expect(callServiceSpy).toHaveBeenCalledWith(vacuumEntity.entity_id.split('.')[0], 'start', vacuumEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'RvcRunMode', 'changeToMode', { newMode: 1 });
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(1);
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.SeekingCharger);
    expect(callServiceSpy).toHaveBeenCalledWith(vacuumEntity.entity_id.split('.')[0], 'return_to_base', vacuumEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'RvcRunMode', 'changeToMode', { newMode: 1 });
    expect(callServiceSpy).not.toHaveBeenCalled();

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'RvcRunMode', 'changeToMode', { newMode: 2 });
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(2);
    expect(callServiceSpy).toHaveBeenCalledWith(vacuumEntity.entity_id.split('.')[0], 'start', vacuumEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'RvcOperationalState', 'pause');
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(2); // Pause no longer forces RvcRunMode back to Idle: currentMode stays Cleaning
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.Paused);
    expect(callServiceSpy).toHaveBeenCalledWith(vacuumEntity.entity_id.split('.')[0], 'pause', vacuumEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'RvcOperationalState', 'resume');
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(2);
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.Running);
    expect(callServiceSpy).toHaveBeenCalledWith(vacuumEntity.entity_id.split('.')[0], 'start', vacuumEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'RvcOperationalState', 'goHome');
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(2); // GoHome no longer forces RvcRunMode back to Idle: currentMode stays Cleaning
    expect(device.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.SeekingCharger); // GoHome now transitions through SeekingCharger instead of jumping straight to Docked
    expect(callServiceSpy).toHaveBeenCalledWith(vacuumEntity.entity_id.split('.')[0], 'return_to_base', vacuumEntity.entity_id, undefined);

    vi.clearAllMocks();
    haPlatform.ha.hassStates.set(vacuumEntity.entity_id, {
      ...vacuumState,
      attributes: { ...vacuumState.attributes, supported_features: VacuumEntityFeature.LOCATE + VacuumEntityFeature.STOP },
    } as unknown as HassState);
    await invokeBehaviorCommand(device, 'RvcRunMode', 'changeToMode', { newMode: 1 });
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(1);
    expect(callServiceSpy).toHaveBeenCalledWith(vacuumEntity.entity_id.split('.')[0], 'stop', vacuumEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'RvcRunMode', 'changeToMode', { newMode: 2 });
    expect(device.getAttribute(RvcRunMode.id, 'currentMode')).toBe(2);
    expect(callServiceSpy).toHaveBeenCalledWith(vacuumEntity.entity_id.split('.')[0], 'start', vacuumEntity.entity_id, undefined);

    vi.clearAllMocks();
    haPlatform.ha.hassStates.set(vacuumEntity.entity_id, {
      ...vacuumState,
      attributes: { ...vacuumState.attributes, supported_features: VacuumEntityFeature.LOCATE },
    } as unknown as HassState);
    await invokeBehaviorCommand(device, 'RvcOperationalState', 'goHome');
    await invokeBehaviorCommand(device, 'RvcRunMode', 'changeToMode', { newMode: 1 });
    expect(callServiceSpy).not.toHaveBeenCalled();

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'Identify', 'identify', { identifyTime: 5 });
    expect(callServiceSpy).toHaveBeenCalledWith('vacuum', 'locate', vacuumEntity.entity_id);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'Identify', 'identify', { identifyTime: 0 });
    expect(callServiceSpy).not.toHaveBeenCalled();
    expect(device.getAttribute('Identify', 'identifyTime')).toBe(0);

    // setDebug(false);
    haPlatform.config.enableServerRvc = false;

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register an Color Temperature Light device', async () => {
    const lightDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00cc6b',
      labels: [],
      name: 'Color Temperature Light',
      name_by_user: null,
    } as unknown as HassDevice;

    const lightDeviceEntity = {
      area_id: null,
      device_id: lightDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'light.light_ct',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450cc2b0aa',
      labels: [],
      name: null,
      original_name: 'Color Temperature Light',
    } as unknown as HassEntity;

    const lightDeviceEntityState = {
      entity_id: lightDeviceEntity.entity_id,
      state: 'on',
      attributes: {
        device_class: 'light',
        supported_color_modes: ['onoff', 'brightness', 'color_temp'],
        color_mode: 'color_temp',
        brightness: 100,
        color_temp_kelvin: 5000, // Mireds 200
        // min_color_temp_kelvin: 2500, // Maximum mireds 400
        // max_color_temp_kelvin: 6500, // Minimum mireds 153
        min_color_temp_kelvin: null, // Maximum mireds 400
        max_color_temp_kelvin: null, // Minimum mireds 153
        friendly_name: 'Light Light Ct',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(lightDevice.id, lightDevice);
    haPlatform.ha.hassEntities.set(lightDeviceEntity.entity_id, lightDeviceEntity);
    haPlatform.ha.hassStates.set(lightDeviceEntityState.entity_id, lightDeviceEntityState);

    haPlatform.config.namePostfix = '#10';
    haPlatform.config.postfix = '#10';

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(lightDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(lightDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(addClusterServerColorTemperatureColorControlSpy).toHaveBeenCalledWith(lightDeviceEntity.entity_id, 153, 500);
    expect(device.serialNumber).toBe('d80898f83188759ed7329e97df00c#10');
    expect(haPlatform.getSelectDevices()).toContainEqual(
      expect.objectContaining({
        serialNumber: 'd80898f83188759ed7329e97df00c#10',
        deviceName: 'Color Temperature Light #10',
        entities: [expect.objectContaining({ name: lightDeviceEntity.entity_id })],
      }),
    );
    expect(haPlatform.getSelectDevices().find((d) => d.serialNumber === lightDevice.id)).toBeUndefined();

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(500); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${lightDeviceEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(LevelControl.id, 'currentLevel', 100, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(ColorControl.id, 'colorMode', ColorControl.ColorMode.ColorTemperatureMireds, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(ColorControl.id, 'colorTemperatureMireds', 200, expect.anything());

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightDeviceEntity.entity_id.split('.')[0], 'turn_on', lightDeviceEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(lightDeviceEntity.entity_id.split('.')[0], 'turn_off', lightDeviceEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevelWithOnOff', {
      level: 50,
      transitionTime: 100, // tenths of seconds
      optionsMask: { executeIfOff: true, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: true, coupleColorTempToLevel: false },
    });
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightDeviceEntity.entity_id.split('.')[0], 'turn_on', lightDeviceEntity.entity_id, {
      brightness: 50,
      // color_temp_kelvin: 5000,
      transition: 10,
    }); // The last Matter state + request.level + transition time in seconds

    // Clean the test environment
    haPlatform.config.namePostfix = '';
    haPlatform.config.postfix = '';
    await cleanup();
  });

  it('should call onStart and register an Rgb Light device', async () => {
    const lightDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee6b',
      labels: [],
      name: 'Light',
      name_by_user: null,
    } as unknown as HassDevice;

    const lightDeviceEntity = {
      area_id: null,
      device_id: lightDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'light.light',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0aa',
      labels: [],
      name: null,
      original_name: 'Light',
    } as unknown as HassEntity;

    const lightDeviceEntityState = {
      entity_id: lightDeviceEntity.entity_id,
      state: 'on',
      attributes: {
        device_class: 'light',
        supported_color_modes: ['onoff', 'brightness', 'rgb'],
        color_mode: 'hs',
        brightness: 100,
        hs_color: [180, 50], // Hue and Saturation
        rgb_color: [255, 255, 255],
        friendly_name: 'Light Light',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(lightDevice.id, lightDevice);
    haPlatform.ha.hassEntities.set(lightDeviceEntity.entity_id, lightDeviceEntity);
    haPlatform.ha.hassStates.set(lightDeviceEntityState.entity_id, lightDeviceEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(lightDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(lightDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(addClusterServerColorControlSpy).toHaveBeenCalledWith(lightDeviceEntity.entity_id, 153, 500);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(500); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${lightDeviceEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(LevelControl.id, 'currentLevel', 100, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(ColorControl.id, 'colorMode', ColorControl.ColorMode.CurrentHueAndCurrentSaturation, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(ColorControl.id, 'currentHue', 127, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(ColorControl.id, 'currentSaturation', 127, expect.anything());

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Fan device', async () => {
    const fanDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee7a',
      labels: [],
      name: 'Fan',
      name_by_user: null,
    } as unknown as HassDevice;

    const fanEntity = {
      area_id: null,
      device_id: fanDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'fan.fan',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ab',
      labels: [],
      name: null,
      original_name: 'Fan',
    } as unknown as HassEntity;

    const fanState = {
      entity_id: fanEntity.entity_id,
      state: 'on',
      attributes: {
        preset_mode: 'high',
        percentage: 50,
        friendly_name: 'Fan Fan',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(fanDevice.id, fanDevice);
    haPlatform.ha.hassEntities.set(fanEntity.entity_id, fanEntity);
    haPlatform.ha.hassStates.set(fanState.entity_id, fanState);

    // setDebug(true);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(fanDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(fanDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      expect.stringContaining(
        `= fan device ${CYAN}${fanEntity.entity_id}${db} preset_modes: ${CYAN}${String(fanState.attributes['preset_modes'])}${db} direction: ${CYAN}${String(fanState.attributes['direction'])}${db} oscillating: ${CYAN}${String(fanState.attributes['oscillating'])}${db}`,
      ),
    );
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(0);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(2);
    expect(subscribeAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'fanMode', expect.anything(), expect.anything());
    expect(subscribeAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'percentSetting', expect.anything(), expect.anything());
    /* TODO remove comemnt when require Matterbridge 3.8.1 or higher
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Subscribed endpoint ${or}${device.id}${db}:${or}undefined${db} attribute ${hk}FanControl${db}.${hk}fanMode$Changed${db}`),
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Subscribed endpoint ${or}${device.id}${db}:${or}undefined${db} attribute ${hk}FanControl${db}.${hk}percentSetting$Changed${db}`),
    );
    */

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${fanEntity.entity_id}${db}...`);
    expect(setAttributeSpy).not.toHaveBeenCalledWith(FanControl.id, 'fanMode', FanControl.FanMode.Auto, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'fanMode', FanControl.FanMode.High, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'percentCurrent', 50, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(fanDevice.id, fanEntity.entity_id, fanState, { ...fanState, state: 'off' });
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(setAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'fanMode', FanControl.FanMode.Off, expect.anything());
    expect(device.getAttribute(FanControl.id, 'fanMode')).toBe(FanControl.FanMode.Off);

    // Simulate a not changed in fan mode and call the event handler
    vi.clearAllMocks();
    await invokeSubscribeHandler(device, FanControl.id, 'fanMode', FanControl.FanMode.Medium, FanControl.FanMode.Auto);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`Subscribed attribute ${hk}FanControl${db}:${hk}fanMode${db} on endpoint ${or}${device.maybeId}${db}:${or}${device.maybeNumber}${db} changed`),
    );

    // Simulate a change in percentCurrent and call the event handler
    vi.clearAllMocks();
    await invokeSubscribeHandler(device, FanControl.id, 'percentSetting', 30, 80);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`Subscribed attribute ${hk}FanControl${db}:${hk}percentSetting${db} on endpoint ${or}${device.maybeId}${db}:${or}${device.maybeNumber}${db} changed`),
    );

    // setDebug(false);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Complete Fan device', async () => {
    const fanDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee7a',
      labels: [],
      name: 'Fan Complete',
      name_by_user: null,
    } as unknown as HassDevice;

    const fanEntity = {
      area_id: null,
      device_id: fanDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'fan.fan_complete',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ab',
      labels: [],
      name: null,
      original_name: 'Fan Complete',
    } as unknown as HassEntity;

    const fanState = {
      entity_id: fanEntity.entity_id,
      state: 'on',
      attributes: {
        preset_mode: 'high',
        preset_modes: ['low', 'medium', 'high', 'auto', 'natural_wind', 'sleep_wind'],
        percentage: 50,
        direction: 'forward',
        oscillating: true,
        friendly_name: 'Fan complete',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(fanDevice.id, fanDevice);
    haPlatform.ha.hassEntities.set(fanEntity.entity_id, fanEntity);
    haPlatform.ha.hassStates.set(fanState.entity_id, fanState);

    // setDebug(true);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(fanDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(fanDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      expect.stringContaining(
        `= fan device ${CYAN}${fanEntity.entity_id}${db} preset_modes: ${CYAN}${String(fanState.attributes['preset_modes'])}${db} direction: ${CYAN}${String(fanState.attributes['direction'])}${db} oscillating: ${CYAN}${String(fanState.attributes['oscillating'])}${db}`,
      ),
    );
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(0);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(4);
    expect(subscribeAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'fanMode', expect.anything(), expect.anything());
    expect(subscribeAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'percentSetting', expect.anything(), expect.anything());
    expect(subscribeAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'airflowDirection', expect.anything(), expect.anything());
    expect(subscribeAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'rockSetting', expect.anything(), expect.anything());
    /* TODO remove comemnt when require Matterbridge 3.8.1 or higher
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Subscribed endpoint ${or}${device.id}${db}:${or}undefined${db} attribute ${hk}FanControl${db}.${hk}fanMode$Changed${db}`),
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Subscribed endpoint ${or}${device.id}${db}:${or}undefined${db} attribute ${hk}FanControl${db}.${hk}percentSetting$Changed${db}`),
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Subscribed endpoint ${or}${device.id}${db}:${or}undefined${db} attribute ${hk}FanControl${db}.${hk}airflowDirection$Changed${db}`),
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Subscribed endpoint ${or}${device.id}${db}:${or}undefined${db} attribute ${hk}FanControl${db}.${hk}rockSetting$Changed${db}`),
    );
    */

    vi.clearAllMocks();
    console.warn(`Configuring state of entity ${CYAN}${fanEntity.entity_id}${db}...`);
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${fanEntity.entity_id}${db}...`);
    expect(setAttributeSpy).not.toHaveBeenCalledWith(FanControl.id, 'fanMode', FanControl.FanMode.Auto, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'fanMode', FanControl.FanMode.High, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'percentCurrent', 50, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'airflowDirection', FanControl.AirflowDirection.Forward, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'rockSetting', { rockLeftRight: false, rockUpDown: false, rockRound: true }, expect.anything());

    vi.clearAllMocks();
    console.warn(`Updating state of entity ${CYAN}${fanEntity.entity_id}${db}...`);
    await haPlatform.updateHandler(fanDevice.id, fanEntity.entity_id, fanState, { ...fanState, state: 'off' });
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(setAttributeSpy).toHaveBeenCalledWith(FanControl.id, 'fanMode', FanControl.FanMode.Off, expect.anything());
    expect(device.getAttribute(FanControl.id, 'fanMode')).toBe(FanControl.FanMode.Off);

    vi.clearAllMocks();
    console.warn(`Subscribe state of entity ${CYAN}${fanEntity.entity_id}${db}...`);

    // Simulate a not changed in fan mode and call the event handler
    vi.clearAllMocks();
    await invokeSubscribeHandler(device, FanControl.id, 'fanMode', FanControl.FanMode.Medium, FanControl.FanMode.Medium);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      `Subscribed attribute ${hk}FanControl${db}:${hk}fanMode${db} on endpoint ${or}${device.maybeId}${db}:${or}${device.maybeNumber}${db} not changed: skipping it`,
    );

    // Simulate a change in fan mode and call the event handler
    vi.clearAllMocks();
    await invokeSubscribeHandler(device, FanControl.id, 'fanMode', FanControl.FanMode.Medium, FanControl.FanMode.Auto);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`Subscribed attribute ${hk}FanControl${db}:${hk}fanMode${db} on endpoint ${or}${device.maybeId}${db}:${or}${device.maybeNumber}${db} changed`),
    );

    // Simulate a change in fan mode and call the event handler with wrong parameter
    vi.clearAllMocks();
    // oxlint-disable-next-line typescript/no-deprecated
    await invokeSubscribeHandler(device, FanControl.id, 'fanMode', FanControl.FanMode.Smart + 1, FanControl.FanMode.Auto);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`Subscribed attribute ${hk}FanControl${db}:${hk}fanMode${db} on endpoint ${or}${device.maybeId}${db}:${or}${device.maybeNumber}${db} changed`),
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Converter: 7 => null`);

    // Simulate a change in airflowDirection and call the event handler
    vi.clearAllMocks();
    await invokeSubscribeHandler(device, FanControl.id, 'airflowDirection', FanControl.AirflowDirection.Reverse, FanControl.AirflowDirection.Forward);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(
        `Subscribed attribute ${hk}FanControl${db}:${hk}airflowDirection${db} on endpoint ${or}${device.maybeId}${db}:${or}${device.maybeNumber}${db} changed`,
      ),
    );

    // Simulate a change in rockSetting and call the event handler
    vi.clearAllMocks();
    await invokeSubscribeHandler(
      device,
      FanControl.id,
      'rockSetting',
      { rockLeftRight: false, rockUpDown: false, rockRound: false },
      { rockLeftRight: false, rockUpDown: false, rockRound: true },
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`Subscribed attribute ${hk}FanControl${db}:${hk}rockSetting${db} on endpoint ${or}${device.maybeId}${db}:${or}${device.maybeNumber}${db} changed`),
    );

    // setDebug(false);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Climate device', async () => {
    const climateDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee7a',
      labels: [],
      name: 'Climate',
      name_by_user: null,
    } as unknown as HassDevice;

    const climateDeviceEntity = {
      area_id: null,
      device_id: climateDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'climate.climate_auto',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ab',
      labels: [],
      name: null,
      original_name: 'Climate',
    } as unknown as HassEntity;

    const climateDeviceEntityState = {
      entity_id: climateDeviceEntity.entity_id,
      state: 'heat_cool',
      attributes: {
        hvac_modes: ['heat_cool', 'heat', 'cool', 'off'],
        hvac_mode: 'heat_cool',
        current_temperature: 20,
        target_temp_low: 10,
        target_temp_high: 30,
        friendly_name: 'Climate Climate auto',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(climateDevice.id, climateDevice);
    haPlatform.ha.hassEntities.set(climateDeviceEntity.entity_id, climateDeviceEntity);
    haPlatform.ha.hassStates.set(climateDeviceEntityState.entity_id, climateDeviceEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(climateDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(climateDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledWith(Thermostat.id, 'systemMode', expect.anything(), expect.anything());
    expect(subscribeAttributeSpy).toHaveBeenCalledWith(Thermostat.id, 'occupiedHeatingSetpoint', expect.anything(), expect.anything());
    expect(subscribeAttributeSpy).toHaveBeenCalledWith(Thermostat.id, 'occupiedCoolingSetpoint', expect.anything(), expect.anything());
    /* TODO remove comemnt when require Matterbridge 3.8.1 or higher
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Subscribed endpoint ${or}${device.id}${db}:${or}undefined${db} attribute ${hk}Thermostat${db}.${hk}systemMode$Changed${db}`),
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Subscribed endpoint ${or}${device.id}${db}:${or}undefined${db} attribute ${hk}Thermostat${db}.${hk}occupiedHeatingSetpoint$Changed${db}`),
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`${db}Subscribed endpoint ${or}${device.id}${db}:${or}undefined${db} attribute ${hk}Thermostat${db}.${hk}occupiedCoolingSetpoint$Changed${db}`),
    );
    */

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${climateDeviceEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(Thermostat.id, 'systemMode', Thermostat.SystemMode.Auto, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(Thermostat.id, 'occupiedHeatingSetpoint', 1000, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(Thermostat.id, 'occupiedCoolingSetpoint', 3000, expect.anything());

    // Simulate a not changed in fan mode and call the event handler
    await device.act((agent) =>
      // @ts-expect-error not typed agent
      agent['thermostat'].events['systemMode$Changed'].emit(Thermostat.SystemMode.Auto, Thermostat.SystemMode.Off, { ...agent.context, offline: false, fabric: 1 }),
    );
    // Simulate a change in fan mode and call the event handler
    await device.act((agent) =>
      // @ts-expect-error not typed agent
      agent['thermostat'].events['systemMode$Changed'].emit(Thermostat.SystemMode.Cool, Thermostat.SystemMode.Auto, { ...agent.context, offline: false, fabric: 1 }),
    );
    // Simulate a change in fan mode and call the event handler with wrong parameter
    await device.act((agent) =>
      // @ts-expect-error not typed agent
      agent['thermostat'].events['systemMode$Changed'].emit(Thermostat.SystemMode.Heat, Thermostat.SystemMode.Cool, { ...agent.context, offline: false, fabric: 1 }),
    );
    // Simulate a not changed in fan mode and call the event handler
    await device.act((agent) =>
      // @ts-expect-error not typed agent
      agent['thermostat'].events['systemMode$Changed'].emit(Thermostat.SystemMode.Auto, Thermostat.SystemMode.Off, { ...agent.context, offline: false, fabric: 1 }),
    );

    // Simulate a change in occupiedHeatingSetpoint and call the event handler
    vi.clearAllMocks();
    await invokeSubscribeHandler(device, Thermostat.id, 'occupiedHeatingSetpoint', 1200, 1000);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(
        `Subscribed attribute ${hk}Thermostat${db}:${hk}occupiedHeatingSetpoint${db} on endpoint ${or}${device.maybeId}${db}:${or}${device.maybeNumber}${db} changed`,
      ),
    );
    expect(callServiceSpy).toHaveBeenCalledWith('climate', 'set_temperature', climateDeviceEntity.entity_id, {
      target_temp_high: 30,
      target_temp_low: 12,
    });

    // Simulate a change in occupiedCoolingSetpoint and call the event handler
    vi.clearAllMocks();
    await invokeSubscribeHandler(device, Thermostat.id, 'occupiedCoolingSetpoint', 2800, 3000);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(
        `Subscribed attribute ${hk}Thermostat${db}:${hk}occupiedCoolingSetpoint${db} on endpoint ${or}${device.maybeId}${db}:${or}${device.maybeNumber}${db} changed`,
      ),
    );
    expect(callServiceSpy).toHaveBeenCalledWith('climate', 'set_temperature', climateDeviceEntity.entity_id, {
      target_temp_high: 28,
      target_temp_low: 10,
    });

    // Clean the test environment
    await cleanup();
  });

  it('should update systemMode when individual climate entities switch to auto', async () => {
    haPlatform.ha.hassEntities.set(climateEntity.entity_id, climateEntity);
    haPlatform.ha.hassStates.set(climateState.entity_id, climateState);
    haPlatform.ha.hassEntities.set(climateHeatAutoEntity.entity_id, climateHeatAutoEntity);
    haPlatform.ha.hassStates.set(climateHeatAutoState.entity_id, climateHeatAutoState);
    haPlatform.ha.hassEntities.set(climateCoolEntity.entity_id, climateCoolEntity);
    haPlatform.ha.hassStates.set(climateCoolState.entity_id, climateCoolState);
    haPlatform.ha.hassEntities.set(climateHeatAndCoolEntity.entity_id, climateHeatAndCoolEntity);
    haPlatform.ha.hassStates.set(climateHeatAndCoolState.entity_id, climateHeatAndCoolState);

    // setDebug(true);
    await haPlatform.onStart('Test reason');
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(4);
    expect(haPlatform.matterbridgeDevices.size).toBe(4);
    await haPlatform.onConfigure();

    // AutoMode (heat_cool): off => Off, auto => Auto
    device = haPlatform.matterbridgeDevices.get(climateEntity.entity_id) as MatterbridgeEndpoint;
    await haPlatform.updateHandler(climateEntity.entity_id, climateState.entity_id, climateState, { ...climateState, state: 'off' });
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Off);
    await haPlatform.updateHandler(climateEntity.entity_id, climateState.entity_id, climateState, { ...climateState, state: 'auto' });
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Auto);

    // Heating only (#247 [off, auto, heat]): starts in off, auto => Heat (before the fix systemMode stayed Off)
    device = haPlatform.matterbridgeDevices.get(climateHeatAutoEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Off);
    await haPlatform.updateHandler(climateHeatAutoEntity.entity_id, climateHeatAutoState.entity_id, climateHeatAutoState, { ...climateHeatAutoState, state: 'auto' });
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Heat);
    expect(device.getAttribute(Thermostat.id, 'occupiedHeatingSetpoint')).toBe(2100);

    // Cooling only: off => Off, auto => Cool
    device = haPlatform.matterbridgeDevices.get(climateCoolEntity.entity_id) as MatterbridgeEndpoint;
    await haPlatform.updateHandler(climateCoolEntity.entity_id, climateCoolState.entity_id, climateCoolState, { ...climateCoolState, state: 'off' });
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Off);
    await haPlatform.updateHandler(climateCoolEntity.entity_id, climateCoolState.entity_id, climateCoolState, { ...climateCoolState, state: 'auto' });
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Cool);

    // Heating and cooling without heat_cool: starts in off (systemMode Off)
    device = haPlatform.matterbridgeDevices.get(climateHeatAndCoolEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Off);
    // auto, idle, no current_temperature => unchanged (Off)
    await haPlatform.updateHandler(climateHeatAndCoolEntity.entity_id, climateHeatAndCoolState.entity_id, climateHeatAndCoolState, {
      ...climateHeatAndCoolState,
      state: 'auto',
      attributes: { ...climateHeatAndCoolState.attributes, hvac_action: HVACAction.IDLE, current_temperature: null },
    });
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Off);
    // auto, idle, target 21 >= current 19 => Heat
    await haPlatform.updateHandler(climateHeatAndCoolEntity.entity_id, climateHeatAndCoolState.entity_id, climateHeatAndCoolState, {
      ...climateHeatAndCoolState,
      state: 'auto',
      attributes: { ...climateHeatAndCoolState.attributes, hvac_action: HVACAction.IDLE },
    });
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Heat);
    // auto, cooling => Cool
    await haPlatform.updateHandler(climateHeatAndCoolEntity.entity_id, climateHeatAndCoolState.entity_id, climateHeatAndCoolState, {
      ...climateHeatAndCoolState,
      state: 'auto',
      attributes: { ...climateHeatAndCoolState.attributes, hvac_action: HVACAction.COOLING },
    });
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Cool);
    // auto, idle => unchanged (Cool)
    await haPlatform.updateHandler(climateHeatAndCoolEntity.entity_id, climateHeatAndCoolState.entity_id, climateHeatAndCoolState, {
      ...climateHeatAndCoolState,
      state: 'auto',
      attributes: { ...climateHeatAndCoolState.attributes, hvac_action: HVACAction.IDLE },
    });
    expect(device.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Cool);

    // The systemMode changes are local: Home Assistant is never asked to leave 'auto'
    expect(callServiceSpy).not.toHaveBeenCalledWith('climate', 'set_hvac_mode', expect.anything(), expect.anything());

    // Clean the test environment
    await cleanup();

    // setDebug(false);
  });

  it('should call onStart and register a binary_sensor without device_class', async () => {
    const contactDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Contact Sensor',
      name_by_user: null,
    } as unknown as HassDevice;

    const contactDeviceEntity = {
      area_id: null,
      device_id: contactDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'binary_sensor.door_contact',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Contact Sensor',
    } as unknown as HassEntity;

    const contactDeviceEntityState = {
      entity_id: contactDeviceEntity.entity_id,
      state: 'on', // 'on' for open, 'off' for closed
      attributes: { friendly_name: 'Contact Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(contactDevice.id, contactDevice);
    haPlatform.ha.hassEntities.set(contactDeviceEntity.entity_id, contactDeviceEntity);
    haPlatform.ha.hassStates.set(contactDeviceEntityState.entity_id, contactDeviceEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(contactDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(contactDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // Contact Sensor: true = closed or contact, false = open or no contact
    expect(addClusterServerBooleanStateSpy).toHaveBeenCalledWith(contactDeviceEntity.entity_id, false);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${contactDeviceEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(contactDevice.id, contactDeviceEntityState.entity_id, contactDeviceEntityState, { ...contactDeviceEntityState, state: 'off' }); // 'on' for open, 'off' for closed
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', true, expect.anything()); // Contact Sensor: true = closed or contact, false = open or no contact

    vi.clearAllMocks();
    await haPlatform.updateHandler(contactDevice.id, contactDeviceEntityState.entity_id, contactDeviceEntityState, { ...contactDeviceEntityState, state: 'on' }); // 'on' for open, 'off' for closed
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything()); // Contact Sensor: true = closed or contact, false = open or no contact

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Contact device', async () => {
    const contactDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Contact Sensor',
      name_by_user: null,
    } as unknown as HassDevice;

    const contactDeviceEntity = {
      area_id: null,
      device_id: contactDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'binary_sensor.door_contact',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Contact Sensor',
    } as unknown as HassEntity;

    const contactDeviceEntityState = {
      entity_id: contactDeviceEntity.entity_id,
      state: 'on', // 'on' for open, 'off' for closed
      attributes: { device_class: 'door', friendly_name: 'Contact Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(contactDevice.id, contactDevice);
    haPlatform.ha.hassEntities.set(contactDeviceEntity.entity_id, contactDeviceEntity);
    haPlatform.ha.hassStates.set(contactDeviceEntityState.entity_id, contactDeviceEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(contactDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(contactDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // Contact Sensor: true = closed or contact, false = open or no contact
    expect(addClusterServerBooleanStateSpy).toHaveBeenCalledWith(contactDeviceEntity.entity_id, false);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${contactDeviceEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(contactDevice.id, contactDeviceEntityState.entity_id, contactDeviceEntityState, { ...contactDeviceEntityState, state: 'off' }); // 'on' for open, 'off' for closed
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', true, expect.anything()); // Contact Sensor: true = closed or contact, false = open or no contact

    vi.clearAllMocks();
    await haPlatform.updateHandler(contactDevice.id, contactDeviceEntityState.entity_id, contactDeviceEntityState, { ...contactDeviceEntityState, state: 'on' }); // 'on' for open, 'off' for closed
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything()); // Contact Sensor: true = closed or contact, false = open or no contact

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Leak device', async () => {
    const leakDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Leak Sensor',
      name_by_user: null,
    } as unknown as HassDevice;

    const leakDeviceEntity = {
      area_id: null,
      device_id: leakDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'binary_sensor.leak_sensor',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Leak Sensor',
    } as unknown as HassEntity;

    const leakDeviceEntityState = {
      entity_id: leakDeviceEntity.entity_id,
      state: 'off', // 'on' for leak, 'off' for no leak
      attributes: { device_class: 'moisture', friendly_name: 'Leak Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(leakDevice.id, leakDevice);
    haPlatform.ha.hassEntities.set(leakDeviceEntity.entity_id, leakDeviceEntity);
    haPlatform.ha.hassStates.set(leakDeviceEntityState.entity_id, leakDeviceEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(leakDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(leakDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // Water Leak Detector: true = leak, false = no leak
    expect(addClusterServerBooleanStateSpy).toHaveBeenCalledWith(leakDeviceEntity.entity_id, false);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${leakDeviceEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything()); // Water Leak Detector: true = leak, false = no leak

    vi.clearAllMocks();
    await haPlatform.updateHandler(leakDevice.id, leakDeviceEntityState.entity_id, leakDeviceEntityState, { ...leakDeviceEntityState, state: 'on' }); // 'on' for leak, 'off' for no leak
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', true, expect.anything()); // Water Leak Detector: true = leak, false = no leak

    vi.clearAllMocks();
    await haPlatform.updateHandler(leakDevice.id, leakDeviceEntityState.entity_id, leakDeviceEntityState, { ...leakDeviceEntityState, state: 'off' }); // 'on' for leak, 'off' for no leak
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything()); // Water Leak Detector: true = leak, false = no leak

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Presence device', async () => {
    const presenceDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd83398f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Presence Sensor',
      name_by_user: null,
    } as unknown as HassDevice;

    const presenceEntity = {
      area_id: null,
      device_id: presenceDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'binary_sensor.door_contact',
      has_entity_name: true,
      id: '0b33a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Presence Sensor',
    } as unknown as HassEntity;

    const presenceState = {
      entity_id: presenceEntity.entity_id,
      state: 'off', // 'on' for detected, 'off' for not detected
      attributes: {
        device_class: 'presence',
        friendly_name: 'Presence Sensor',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(presenceDevice.id, presenceDevice);
    haPlatform.ha.hassEntities.set(presenceEntity.entity_id, presenceEntity);
    haPlatform.ha.hassStates.set(presenceState.entity_id, presenceState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(presenceDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(presenceDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.deviceTypes.has(occupancySensor.code)).toBeTruthy();
    expect(device.getAttribute(OccupancySensing.id, 'occupancy')).toEqual({ occupied: false }); // Presence Sensor: true = detected, false = not detected

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${presenceEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OccupancySensing.id, 'occupancy', { occupied: false }, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(presenceDevice.id, presenceState.entity_id, presenceState, { ...presenceState, state: 'on' }); // 'on' for detected, 'off' for not detected
    expect(setAttributeSpy).toHaveBeenCalledWith(OccupancySensing.id, 'occupancy', { occupied: true }, expect.anything()); // Presence Sensor: { occupied: boolean }

    vi.clearAllMocks();
    await haPlatform.updateHandler(presenceDevice.id, presenceState.entity_id, presenceState, { ...presenceState, state: 'off' }); // 'on' for detected, 'off' for not detected
    expect(setAttributeSpy).toHaveBeenCalledWith(OccupancySensing.id, 'occupancy', { occupied: false }, expect.anything()); // Presence Sensor: { occupied: boolean }

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Smoke device', async () => {
    const smokeDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: 'd80898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Smoke Sensor',
      name_by_user: null,
    } as unknown as HassDevice;

    const smokeDeviceEntity = {
      area_id: null,
      device_id: smokeDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'binary_sensor.smoke_sensor',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Smoke Sensor',
    } as unknown as HassEntity;

    const smokeDeviceEntityState = {
      entity_id: smokeDeviceEntity.entity_id,
      state: 'off', // 'on' for smoke, 'off' for no smoke
      attributes: { device_class: 'smoke', friendly_name: 'Smoke Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(smokeDevice.id, smokeDevice);
    haPlatform.ha.hassEntities.set(smokeDeviceEntity.entity_id, smokeDeviceEntity);
    haPlatform.ha.hassStates.set(smokeDeviceEntityState.entity_id, smokeDeviceEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(smokeDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(smokeDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.ExpressedState.Normal);
    // No battery entity: the SmokeCoAlarm endpoint gets a battery PowerSource with unknown level (Matter 1.6.1)
    expect(device.getAttribute(PowerSource.id, 'batChargeLevel')).toBe(PowerSource.BatChargeLevel.Ok);
    expect(device.getAttribute(PowerSource.id, 'batPercentRemaining')).toBeNull();
    expect(device.getAttribute(SmokeCoAlarm.id, 'coState')).toBe(undefined);
    expect(addClusterServerSmokeAlarmSmokeCoAlarmSpy).toHaveBeenCalledWith(smokeDeviceEntity.entity_id, SmokeCoAlarm.ExpressedState.Normal);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${smokeDeviceEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'smokeState', SmokeCoAlarm.AlarmState.Normal, expect.anything());
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.Normal);
    expect(triggerEventSpy).not.toHaveBeenCalled();

    const offState = smokeDeviceEntityState; // 'on' for smoke, 'off' for no smoke
    const onState = { ...smokeDeviceEntityState, state: 'on' };

    // Startup sync (old_state === new_state like in onConfigure): expressedState follows the state without any event
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, onState, onState);
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', SmokeCoAlarm.ExpressedState.SmokeAlarm, expect.anything());
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.SmokeAlarm);
    expect(triggerEventSpy).not.toHaveBeenCalled();

    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, offState, offState);
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', SmokeCoAlarm.ExpressedState.Normal, expect.anything());
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.Normal);
    expect(triggerEventSpy).not.toHaveBeenCalled();

    // Transition off => on: smokeState Critical, expressedState SmokeAlarm and SmokeAlarm event
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, offState, onState);
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'smokeState', SmokeCoAlarm.AlarmState.Critical, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', SmokeCoAlarm.ExpressedState.SmokeAlarm, expect.anything());
    expect(device.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Critical);
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.SmokeAlarm);
    expect(triggerEventSpy).toHaveBeenCalledTimes(1);
    expect(triggerEventSpy).toHaveBeenCalledWith(SmokeCoAlarm, 'smokeAlarm', { alarmSeverityLevel: SmokeCoAlarm.AlarmState.Critical }, expect.anything());
    await expect(triggerEventSpy.mock.results[0].value).resolves.toBe(true); // The event has been emitted on the active endpoint
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Triggering SmokeCoAlarm event ${CYAN}smokeAlarm${db} for entity ${CYAN}${smokeDeviceEntity.entity_id}${db}`);

    // Attribute only update on => on: no expressedState change and no event
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, onState, {
      ...onState,
      attributes: { ...onState.attributes, friendly_name: 'Smoke Sensor Renamed' },
    });
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'smokeState', SmokeCoAlarm.AlarmState.Critical, expect.anything());
    expect(setAttributeSpy).not.toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', expect.anything(), expect.anything());
    expect(triggerEventSpy).not.toHaveBeenCalled();

    // Transition on => unknown: skipped, no smokeState or expressedState change and no event
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, onState, { ...smokeDeviceEntityState, state: 'unknown' });
    expect(setAttributeSpy).not.toHaveBeenCalled();
    expect(triggerEventSpy).not.toHaveBeenCalled();
    expect(device.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Critical);
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.SmokeAlarm);
    expect(loggerDebugSpy).toHaveBeenCalledWith(
      `Update binary_sensor ${CYAN}binary_sensor${db}:${CYAN}smoke${db} state ${CYAN}unknown${db} skipped for entity ${smokeDeviceEntity.entity_id}`,
    );

    // Transition unknown => on: the alarm was already expressed, no new event
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, { ...smokeDeviceEntityState, state: 'unknown' }, onState);
    expect(setAttributeSpy).not.toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', expect.anything(), expect.anything());
    expect(triggerEventSpy).not.toHaveBeenCalled();

    // Transition on => off: smokeState Normal, expressedState Normal and AllClear event
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, onState, offState);
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'smokeState', SmokeCoAlarm.AlarmState.Normal, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', SmokeCoAlarm.ExpressedState.Normal, expect.anything());
    expect(device.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Normal);
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.Normal);
    expect(triggerEventSpy).toHaveBeenCalledTimes(1);
    expect(triggerEventSpy).toHaveBeenCalledWith(SmokeCoAlarm, 'allClear', undefined, expect.anything());
    await expect(triggerEventSpy.mock.results[0].value).resolves.toBe(true); // The event has been emitted on the active endpoint
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Triggering SmokeCoAlarm event ${CYAN}allClear${db} for entity ${CYAN}${smokeDeviceEntity.entity_id}${db}`);

    // Transition off => unavailable => off: no expressedState change and no event
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, offState, { ...smokeDeviceEntityState, state: 'unavailable' });
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, { ...smokeDeviceEntityState, state: 'unavailable' }, offState);
    expect(setAttributeSpy).not.toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', expect.anything(), expect.anything());
    expect(triggerEventSpy).not.toHaveBeenCalled();
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.Normal);

    // Transition on => unknown => off: the unknown state is skipped, then expressedState Normal and AllClear event
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, offState, onState);
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, onState, { ...smokeDeviceEntityState, state: 'unknown' });
    expect(triggerEventSpy).not.toHaveBeenCalled();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, { ...smokeDeviceEntityState, state: 'unknown' }, offState);
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.Normal);
    expect(triggerEventSpy).toHaveBeenCalledTimes(1);
    expect(triggerEventSpy).toHaveBeenCalledWith(SmokeCoAlarm, 'allClear', undefined, expect.anything());

    // Transition off => unavailable => on: expressedState SmokeAlarm and SmokeAlarm event when the device is reachable again
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, offState, { ...smokeDeviceEntityState, state: 'unavailable' });
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, { ...smokeDeviceEntityState, state: 'unavailable' }, onState);
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.SmokeAlarm);
    expect(triggerEventSpy).toHaveBeenCalledTimes(1);
    expect(triggerEventSpy).toHaveBeenCalledWith(SmokeCoAlarm, 'smokeAlarm', { alarmSeverityLevel: SmokeCoAlarm.AlarmState.Critical }, expect.anything());

    // Back to off with AllClear event, then simulate a running self-test (testInProgress true and expressedState Testing)
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, onState, offState);
    await device.setAttribute(SmokeCoAlarm.id, 'testInProgress', true);
    await device.setAttribute(SmokeCoAlarm.id, 'expressedState', SmokeCoAlarm.ExpressedState.Testing);

    // Update off => off during the self-test: expressedState stays Testing and no event
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, offState, offState);
    expect(setAttributeSpy).not.toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', expect.anything(), expect.anything());
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.Testing);
    expect(triggerEventSpy).not.toHaveBeenCalled();

    // Transition off => on during the self-test: the alarm overrides the self-test
    vi.clearAllMocks();
    await haPlatform.updateHandler(smokeDevice.id, smokeDeviceEntityState.entity_id, offState, onState);
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.SmokeAlarm);
    expect(triggerEventSpy).toHaveBeenCalledTimes(1);
    expect(triggerEventSpy).toHaveBeenCalledWith(SmokeCoAlarm, 'smokeAlarm', { alarmSeverityLevel: SmokeCoAlarm.AlarmState.Critical }, expect.anything());

    // Clean the test environment
    await cleanup();
  });

  it('should initialize the SmokeCoAlarm expressedState from the startup state without events', async () => {
    vi.clearAllMocks();
    const smokeOnEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'binary_sensor.smoke_on',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ad',
      labels: [],
      name: null,
      original_name: 'Smoke On',
    } as unknown as HassEntity;
    const smokeOnState = { entity_id: smokeOnEntity.entity_id, state: 'on', attributes: { device_class: 'smoke', friendly_name: 'Smoke On' } } as unknown as HassState;

    const coOnEntity = { ...smokeOnEntity, entity_id: 'binary_sensor.co_on', id: '5625a337cb83edefb1d310450ad2b0ad', original_name: 'CO On' } as unknown as HassEntity;
    const coOnState = { entity_id: coOnEntity.entity_id, state: 'on', attributes: { device_class: 'carbon_monoxide', friendly_name: 'CO On' } } as unknown as HassState;

    haPlatform.ha.hassEntities.set(smokeOnEntity.entity_id, smokeOnEntity);
    haPlatform.ha.hassStates.set(smokeOnState.entity_id, smokeOnState);
    haPlatform.ha.hassEntities.set(coOnEntity.entity_id, coOnEntity);
    haPlatform.ha.hassStates.set(coOnState.entity_id, coOnState);

    await haPlatform.onStart('Test reason');
    expect(haPlatform.matterbridgeDevices.size).toBe(2);
    const smokeOnDevice = haPlatform.matterbridgeDevices.get(smokeOnEntity.entity_id) as MatterbridgeEndpoint;
    const coOnDevice = haPlatform.matterbridgeDevices.get(coOnEntity.entity_id) as MatterbridgeEndpoint;
    expect(smokeOnDevice.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Critical);
    expect(smokeOnDevice.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.SmokeAlarm);
    expect(coOnDevice.getAttribute(SmokeCoAlarm.id, 'coState')).toBe(SmokeCoAlarm.AlarmState.Critical);
    expect(coOnDevice.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.CoAlarm);
    expect(triggerEventSpy).not.toHaveBeenCalled();

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'smokeState', SmokeCoAlarm.AlarmState.Critical, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'coState', SmokeCoAlarm.AlarmState.Critical, expect.anything());
    expect(setAttributeSpy).not.toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', expect.anything(), expect.anything());
    expect(triggerEventSpy).not.toHaveBeenCalled();
    expect(smokeOnDevice.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.SmokeAlarm);
    expect(coOnDevice.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.CoAlarm);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register a Carbon Monoxide device', async () => {
    const coDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: '560898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Carbon Monoxide Sensor',
      name_by_user: null,
    } as unknown as HassDevice;

    const coDeviceEntity = {
      area_id: null,
      device_id: coDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'binary_sensor.co_sensor',
      has_entity_name: true,
      id: '5625a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Carbon Monoxide Sensor',
    } as unknown as HassEntity;

    const coDeviceEntityState = {
      entity_id: coDeviceEntity.entity_id,
      state: 'off', // 'on' for co, 'off' for no co
      attributes: {
        device_class: 'carbon_monoxide',
        friendly_name: 'Carbon Monoxide Sensor',
      },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(coDevice.id, coDevice);
    haPlatform.ha.hassEntities.set(coDeviceEntity.entity_id, coDeviceEntity);
    haPlatform.ha.hassStates.set(coDeviceEntityState.entity_id, coDeviceEntityState);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(coDevice.id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(coDevice.id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(undefined);
    expect(device.getAttribute(SmokeCoAlarm.id, 'coState')).toBe(SmokeCoAlarm.AlarmState.Normal);
    expect(addClusterServerCoAlarmSmokeCoAlarmSpy).toHaveBeenCalledWith(coDeviceEntity.entity_id, SmokeCoAlarm.AlarmState.Normal);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(100); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${coDeviceEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'coState', SmokeCoAlarm.AlarmState.Normal, expect.anything());
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.Normal);
    expect(triggerEventSpy).not.toHaveBeenCalled();

    const offState = coDeviceEntityState; // 'on' for co, 'off' for no co
    const onState = { ...coDeviceEntityState, state: 'on' };

    // Transition off => on: coState Critical, expressedState CoAlarm and COAlarm event
    vi.clearAllMocks();
    await haPlatform.updateHandler(coDevice.id, coDeviceEntityState.entity_id, offState, onState);
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'coState', SmokeCoAlarm.AlarmState.Critical, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', SmokeCoAlarm.ExpressedState.CoAlarm, expect.anything());
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.CoAlarm);
    expect(triggerEventSpy).toHaveBeenCalledTimes(1);
    expect(triggerEventSpy).toHaveBeenCalledWith(SmokeCoAlarm, 'coAlarm', { alarmSeverityLevel: SmokeCoAlarm.AlarmState.Critical }, expect.anything());
    await expect(triggerEventSpy.mock.results[0].value).resolves.toBe(true); // The event has been emitted on the active endpoint
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Triggering SmokeCoAlarm event ${CYAN}coAlarm${db} for entity ${CYAN}${coDeviceEntity.entity_id}${db}`);

    // Attribute only update on => on: no expressedState change and no event
    vi.clearAllMocks();
    await haPlatform.updateHandler(coDevice.id, coDeviceEntityState.entity_id, onState, onState);
    expect(setAttributeSpy).not.toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', expect.anything(), expect.anything());
    expect(triggerEventSpy).not.toHaveBeenCalled();

    // Transition on => unknown: skipped, no coState or expressedState change and no event
    vi.clearAllMocks();
    await haPlatform.updateHandler(coDevice.id, coDeviceEntityState.entity_id, onState, { ...coDeviceEntityState, state: 'unknown' });
    expect(setAttributeSpy).not.toHaveBeenCalled();
    expect(triggerEventSpy).not.toHaveBeenCalled();
    expect(device.getAttribute(SmokeCoAlarm.id, 'coState')).toBe(SmokeCoAlarm.AlarmState.Critical);
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.CoAlarm);

    // Transition on => off: coState Normal, expressedState Normal and AllClear event
    vi.clearAllMocks();
    await haPlatform.updateHandler(coDevice.id, coDeviceEntityState.entity_id, onState, offState);
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'coState', SmokeCoAlarm.AlarmState.Normal, expect.anything());
    expect(setAttributeSpy).toHaveBeenCalledWith(SmokeCoAlarm.id, 'expressedState', SmokeCoAlarm.ExpressedState.Normal, expect.anything());
    expect(device.getAttribute(SmokeCoAlarm.id, 'expressedState')).toBe(SmokeCoAlarm.ExpressedState.Normal);
    expect(triggerEventSpy).toHaveBeenCalledTimes(1);
    expect(triggerEventSpy).toHaveBeenCalledWith(SmokeCoAlarm, 'allClear', undefined, expect.anything());

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register an individual entity binary_sensor Contact device', async () => {
    const contactEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'binary_sensor.door_contact',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Contact Sensor',
    } as unknown as HassEntity;

    const contactState = {
      entity_id: contactEntity.entity_id,
      state: 'on', // 'on' for open, 'off' for closed
      attributes: { device_class: 'door', friendly_name: 'Contact Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(contactEntity.entity_id, contactEntity);
    haPlatform.ha.hassStates.set(contactState.entity_id, contactState);

    // setDebug(true);
    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(contactEntity.entity_id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(contactEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.getChildEndpoints()).toHaveLength(0);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // Contact Sensor: true = closed or contact, false = open or no contact
    expect(addClusterServerBooleanStateSpy).toHaveBeenCalledWith(contactEntity.entity_id, false);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${contactEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything());

    vi.clearAllMocks();
    await haPlatform.updateHandler(contactEntity.entity_id, contactState.entity_id, contactState, { ...contactState, state: 'off' }); // 'on' for open, 'off' for closed
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', true, expect.anything()); // Contact Sensor: true = closed or contact, false = open or no contact

    vi.clearAllMocks();
    await haPlatform.updateHandler(contactEntity.entity_id, contactState.entity_id, contactState, { ...contactState, state: 'on' }); // 'on' for open, 'off' for closed
    expect(setAttributeSpy).toHaveBeenCalledWith(BooleanState.id, 'stateValue', false, expect.anything()); // Contact Sensor: true = closed or contact, false = open or no contact

    // Clean the test environment
    await cleanup();

    // setDebug(false);
  });

  it('should call onStart and register an individual entity sensor Temperature device', async () => {
    const temperatureEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.temperature',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Temperature Sensor',
    } as unknown as HassEntity;

    const temperatureState = {
      entity_id: temperatureEntity.entity_id,
      state: '22.6',
      attributes: { state_class: 'measurement', device_class: 'temperature', friendly_name: 'Temperature Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(temperatureEntity.entity_id, temperatureEntity);
    haPlatform.ha.hassStates.set(temperatureState.entity_id, temperatureState);

    // setDebug(true);
    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(temperatureEntity.entity_id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(temperatureEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.getChildEndpoints()).toHaveLength(0);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.getAttribute(TemperatureMeasurement.id, 'measuredValue')).toBe(null);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${temperatureEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(TemperatureMeasurement.id, 'measuredValue', 2260, expect.anything());
    expect(device.getAttribute(TemperatureMeasurement.id, 'measuredValue')).toBe(2260);

    vi.clearAllMocks();
    await haPlatform.updateHandler(temperatureEntity.entity_id, temperatureState.entity_id, temperatureState, { ...temperatureState, state: '21.2' });
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(setAttributeSpy).toHaveBeenCalledWith(TemperatureMeasurement.id, 'measuredValue', 2120, expect.anything());
    expect(device.getAttribute(TemperatureMeasurement.id, 'measuredValue')).toBe(2120);

    // Clean the test environment
    await cleanup();

    // setDebug(false);
  });

  it('should call onStart and register an individual entity Aqi device', async () => {
    const aqiEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.air_quality',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Air Quality Sensor',
    } as unknown as HassEntity;

    const aqiState = {
      entity_id: aqiEntity.entity_id,
      state: 'fair',
      attributes: { state_class: 'measurement', device_class: 'aqi', friendly_name: 'Air Quality Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(aqiEntity.entity_id, aqiEntity);
    haPlatform.ha.hassStates.set(aqiState.entity_id, aqiState);

    // setDebug(true);
    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(aqiEntity.entity_id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(aqiEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.getChildEndpoints()).toHaveLength(0);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);
    expect(device.getAttribute(AirQuality.id, 'airQuality')).toBe(AirQuality.AirQualityEnum.Unknown);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${aqiEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(AirQuality.id, 'airQuality', AirQuality.AirQualityEnum.Fair, expect.anything());
    expect(device.getAttribute(AirQuality.id, 'airQuality')).toBe(AirQuality.AirQualityEnum.Fair);

    vi.clearAllMocks();
    await haPlatform.updateHandler(aqiEntity.entity_id, aqiEntity.entity_id, aqiState, { ...aqiState, state: 'poor' });
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(setAttributeSpy).toHaveBeenCalledWith(AirQuality.id, 'airQuality', AirQuality.AirQualityEnum.Poor, expect.anything());
    expect(device.getAttribute(AirQuality.id, 'airQuality')).toBe(AirQuality.AirQualityEnum.Poor);

    // Clean the test environment
    await cleanup();

    // setDebug(false);
  });

  it('should call onStart and register an individual entity switch Switch template device', async () => {
    const switchEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'switch.template_switch',
      platform: 'template',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Switch Template',
    } as unknown as HassEntity;

    const switchState = {
      entity_id: switchEntity.entity_id,
      state: 'on',
      attributes: { friendly_name: 'Switch Template' },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(switchEntity.entity_id, switchEntity);
    haPlatform.ha.hassStates.set(switchState.entity_id, switchState);

    // setDebug(true);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(switchEntity.entity_id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(switchEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.getChildEndpoints()).toHaveLength(0);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ switch device ${CYAN}OnOffPlugInUnit${db} cluster ${CYAN}OnOff${db}`);
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(3);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${switchEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);

    vi.clearAllMocks();
    await haPlatform.updateHandler(switchEntity.entity_id, switchState.entity_id, switchState, { ...switchState, state: 'off' });
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', false, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(switchEntity.entity_id.split('.')[0], 'turn_on', switchEntity.entity_id, undefined);

    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(switchEntity.entity_id.split('.')[0], 'turn_off', switchEntity.entity_id, undefined);

    await invokeBehaviorCommand(device, 'onOff', 'toggle');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(switchEntity.entity_id.split('.')[0], 'toggle', switchEntity.entity_id, undefined);

    // setDebug(false);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register an individual entity light Light template device', async () => {
    const lightEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'light.template_light',
      platform: 'template',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Light Template',
    } as unknown as HassEntity;

    const lightState = {
      entity_id: lightEntity.entity_id,
      state: 'on',
      attributes: { supported_color_modes: ['onoff'], friendly_name: 'Light Template' },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(lightEntity.entity_id, lightEntity);
    haPlatform.ha.hassStates.set(lightState.entity_id, lightState);

    // setDebug(true);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(lightEntity.entity_id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(lightEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.getChildEndpoints()).toHaveLength(0);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ light device ${CYAN}OnOffLight${db} cluster ${CYAN}OnOff${db}`);
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(12);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${lightEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);

    vi.clearAllMocks();
    await haPlatform.updateHandler(lightEntity.entity_id, lightState.entity_id, lightState, { ...lightState, state: 'off' });
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', false, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {});

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_off', lightEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'toggle');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {});

    // setDebug(false);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register an individual entity light Dimmer template device', async () => {
    const lightEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'light.template_dimmer',
      platform: 'template',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Dimmer Template',
    } as unknown as HassEntity;

    const lightState = {
      entity_id: lightEntity.entity_id,
      state: 'on',
      attributes: { supported_color_modes: ['brightness'], brightness: 255, friendly_name: 'Dimmer Template' },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(lightEntity.entity_id, lightEntity);
    haPlatform.ha.hassStates.set(lightState.entity_id, lightState);

    // setDebug(true);
    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(lightEntity.entity_id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(lightEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.getChildEndpoints()).toHaveLength(0);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ light device ${CYAN}OnOffLight${db} cluster ${CYAN}OnOff${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ attribute device ${CYAN}DimmableLight${db} cluster ${CYAN}LevelControl${db}`);
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(12);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${lightEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);

    vi.clearAllMocks();
    await haPlatform.updateHandler(lightEntity.entity_id, lightState.entity_id, lightState, { ...lightState, state: 'off' });
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', false, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(254);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {/* brightness: 255*/});

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_off', lightEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'toggle');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {/* brightness: 255 */});

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevel', {
      level: 100,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(100);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 100 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevelWithOnOff', {
      level: 50,
      transitionTime: 100,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(50);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 50, transition: 10 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_off', lightEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevel', {
      level: 100,
      transitionTime: 100,
      optionsMask: { executeIfOff: true, coupleColorTempToLevel: true },
      optionsOverride: { executeIfOff: true, coupleColorTempToLevel: true },
    });
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(100);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('received while the light is off => skipping it'));
    expect(callServiceSpy).not.toHaveBeenCalled();

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevelWithOnOff', {
      level: 1,
      transitionTime: 100,
      optionsMask: { executeIfOff: true, coupleColorTempToLevel: true },
      optionsOverride: { executeIfOff: true, coupleColorTempToLevel: true },
    });
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(1);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('received with level = minLevel => turn off the light'));
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_off', lightEntity.entity_id);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevel', {
      level: 100,
      transitionTime: 100,
      optionsMask: { executeIfOff: true, coupleColorTempToLevel: true },
      optionsOverride: { executeIfOff: true, coupleColorTempToLevel: true },
    });
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(100);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('received while the light is off => skipping it'));
    expect(callServiceSpy).not.toHaveBeenCalled();

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('received while the light is off => turn on the light with attributes'));
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 100 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    // Plain step must be ignored while the light is off (it must not turn the light on)
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'step', {
      stepMode: LevelControl.StepMode.Up,
      stepSize: 20,
      transitionTime: 0,
      optionsMask: { executeIfOff: true, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: true, coupleColorTempToLevel: false },
    });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('received while the light is off => skipping it'));
    expect(callServiceSpy).not.toHaveBeenCalled();

    // Plain step with executeIfOff=false must be skipped without queuing an off update
    vi.clearAllMocks();
    haPlatform.offUpdatedEntities.delete(lightEntity.entity_id);
    await haPlatform.commandHandler(
      {
        request: {
          stepMode: LevelControl.StepMode.Up,
          stepSize: 20,
          transitionTime: 0,
          optionsMask: { executeIfOff: true, coupleColorTempToLevel: false },
          optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
        },
        cluster: 'levelControl',
        attributes: {},
        endpoint: device,
      },
      lightEntity.entity_id,
      'LevelControl.step',
    );
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(false);
    expect(callServiceSpy).not.toHaveBeenCalled();

    // stepWithOnOff is not ignored while the light is off: it is forwarded to Home Assistant
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'LevelControl.stepWithOnOff', {
      stepMode: LevelControl.StepMode.Up,
      stepSize: 20,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('received while the light is off => skipping it'));
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 141 });

    // stepWithOnOff while the light is on forwards relative brightness_step
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'LevelControl.stepWithOnOff', {
      stepMode: LevelControl.StepMode.Up,
      stepSize: 20,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness_step: 20 });

    // stepWithOnOff stepping down to minLevel turns off the light
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'LevelControl.stepWithOnOff', {
      stepMode: LevelControl.StepMode.Down,
      stepSize: 254,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_off', lightEntity.entity_id);

    // stepWithOnOff with missing currentLevel/maxLevel attributes falls back to minLevel and 254
    vi.clearAllMocks();
    const fallbackEndpoint = {
      maybeNumber: device.maybeNumber,
      log: device.log,
      getAttribute: (cluster: unknown): unknown => (cluster === OnOff ? true : null),
    } as any;
    await haPlatform.commandHandler(
      {
        request: {
          stepMode: LevelControl.StepMode.Up,
          stepSize: 20,
          transitionTime: 0,
          optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
          optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
        },
        cluster: 'levelControl',
        attributes: {},
        endpoint: fallbackEndpoint,
      },
      lightEntity.entity_id,
      'LevelControl.stepWithOnOff',
    );
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness_step: 20 });

    // Zero-size step commands must not call Home Assistant or queue off updates
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'step', {
      stepMode: LevelControl.StepMode.Up,
      stepSize: 0,
      transitionTime: 0,
      optionsMask: { executeIfOff: true, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: true, coupleColorTempToLevel: false },
    });
    expect(callServiceSpy).not.toHaveBeenCalled();

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'LevelControl.stepWithOnOff', {
      stepMode: LevelControl.StepMode.Down,
      stepSize: 0,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(callServiceSpy).not.toHaveBeenCalled();

    // Plain step down past minLevel while on must clamp to bounded brightness (1) and keep the light on
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevelWithOnOff', {
      level: 10,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'step', {
      stepMode: LevelControl.StepMode.Down,
      stepSize: 20,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 1 });
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(1);

    // setDebug(false);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register an individual entity light Color Temperature template device', async () => {
    const lightEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'light.template_ct',
      platform: 'template',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity CT Template',
    } as unknown as HassEntity;

    const lightState = {
      entity_id: lightEntity.entity_id,
      state: 'on',
      attributes: {
        supported_color_modes: ['color_temp'],
        brightness: 255,
        color_temp_kelvin: 5000, // Mireds 200
        min_color_temp_kelvin: 2500, // Mireds 400
        max_color_temp_kelvin: 6500, // Mireds 153
        friendly_name: 'Color Temperature Template',
      },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(lightEntity.entity_id, lightEntity);
    haPlatform.ha.hassStates.set(lightState.entity_id, lightState);

    // setDebug(true);
    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(lightEntity.entity_id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(lightEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.getChildEndpoints()).toHaveLength(0);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ light device ${CYAN}OnOffLight${db} cluster ${CYAN}OnOff${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ attribute device ${CYAN}DimmableLight${db} cluster ${CYAN}LevelControl${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ attribute device ${CYAN}ColorTemperatureLight${db} cluster ${CYAN}ColorControl${db}`);
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(12);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${lightEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);

    vi.clearAllMocks();
    await haPlatform.updateHandler(lightEntity.entity_id, lightState.entity_id, lightState, { ...lightState, state: 'off' });
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', false, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(254);

    // This will test Adaptive Lighting
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {/* brightness: 255, color_temp_kelvin: 4000*/});

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_off', lightEntity.entity_id, undefined);

    // This will test Adaptive Lighting
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'toggle');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {/* brightness: 255, color_temp_kelvin: 4000*/});

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevel', {
      level: 100,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(100);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 100 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevelWithOnOff', {
      level: 50,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(50);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 50 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'colorControl', 'moveToColorTemperature', {
      colorTemperatureMireds: 200,
      transitionTime: 0,
      optionsMask: { executeIfOff: true },
      optionsOverride: { executeIfOff: true },
    });
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(200);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { color_temp_kelvin: 5000 });

    // setDebug(false);

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and register an individual entity light Rgb template device', async () => {
    const lightEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'light.template_rgb',
      platform: 'template',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Rgb Template',
    } as unknown as HassEntity;

    const lightState = {
      entity_id: lightEntity.entity_id,
      state: 'on',
      attributes: {
        supported_color_modes: ['color_temp', 'xy', 'hs'],
        brightness: 255,
        color_temp_kelvin: 5000, // Mireds 200
        min_color_temp_kelvin: 2500, // Mireds 400
        max_color_temp_kelvin: 6500, // Mireds 153
        hs_color: [180, 50],
        friendly_name: 'Rgb Template',
      },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(lightEntity.entity_id, lightEntity);
    haPlatform.ha.hassStates.set(lightState.entity_id, lightState);

    // setDebug(true);

    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(lightEntity.entity_id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(lightEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.getChildEndpoints()).toHaveLength(0);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ light device ${CYAN}OnOffLight${db} cluster ${CYAN}OnOff${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ attribute device ${CYAN}DimmableLight${db} cluster ${CYAN}LevelControl${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ attribute device ${CYAN}ColorTemperatureLight${db} cluster ${CYAN}ColorControl${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ attribute device ${CYAN}ExtendedColorLight${db} cluster ${CYAN}ColorControl${db}`);
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(12);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${lightEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);

    vi.clearAllMocks();
    await haPlatform.updateHandler(lightEntity.entity_id, lightState.entity_id, lightState, { ...lightState, state: 'off' });
    // await wait(50); // Wait for async updateHandler operations to complete
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', false, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {/* brightness: 255, hs_color: [0, 0]*/});

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_off', lightEntity.entity_id, undefined);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'toggle');
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {/* brightness: 255, hs_color: [0, 0]*/});

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevel', {
      level: 100,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(100);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 100 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevelWithOnOff', {
      level: 50,
      transitionTime: 0,
      optionsMask: { executeIfOff: false, coupleColorTempToLevel: false },
      optionsOverride: { executeIfOff: false, coupleColorTempToLevel: false },
    });
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(50);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 50 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'colorControl', 'moveToColorTemperature', {
      colorTemperatureMireds: 200,
      transitionTime: 0,
      optionsMask: { executeIfOff: true },
      optionsOverride: { executeIfOff: true },
    });
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(200);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { color_temp_kelvin: 5000 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'colorControl', 'moveToHueAndSaturation', {
      hue: 120,
      saturation: 100,
      transitionTime: 0,
      optionsMask: { executeIfOff: true },
      optionsOverride: { executeIfOff: true },
    });
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(120);
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(100);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { hs_color: [170, 39] });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'colorControl', 'moveToColor', {
      colorX: 13697,
      colorY: 41877,
      transitionTime: 0,
      optionsMask: { executeIfOff: true },
      optionsOverride: { executeIfOff: true },
    });
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(13697);
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(41877);
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { xy_color: [0.209, 0.639] });

    // setDebug(false);

    // Clean the test environment
    await cleanup();
  });

  it('test Adaptive Lightning', async () => {
    const lightEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'light.adaptive_light',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Adaptive Light',
    } as unknown as HassEntity;

    const lightState = {
      entity_id: lightEntity.entity_id,
      state: 'on',
      attributes: {
        supported_color_modes: [ColorMode.COLOR_TEMP, ColorMode.XY, ColorMode.HS],
        color_mode: ColorMode.HS,
        brightness: 100,
        color_temp_kelvin: 5000, // Mireds 200
        min_color_temp_kelvin: 2500, // Mireds 400
        max_color_temp_kelvin: 6500, // Mireds 153
        hs_color: [180, 50],
        friendly_name: 'Adaptive Light',
      },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(lightEntity.entity_id, lightEntity);
    haPlatform.ha.hassStates.set(lightState.entity_id, lightState);

    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);
    expect(haPlatform.matterbridgeDevices.get(lightEntity.entity_id)).toBeDefined();
    device = haPlatform.matterbridgeDevices.get(lightEntity.entity_id) as MatterbridgeEndpoint;
    expect(device.construction.status).toBe(Lifecycle.Status.Active);
    expect(device.getChildEndpoints()).toHaveLength(0);
    expect(aggregator.parts.has(device)).toBeTruthy();
    expect(aggregator.parts.has(device.id)).toBeTruthy();
    // Check default values on the device after first registration
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(254);
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(0);
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(0);
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(0);
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(0);
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(250);
    // Check parser
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ light device ${CYAN}OnOffLight${db} cluster ${CYAN}OnOff${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ attribute device ${CYAN}DimmableLight${db} cluster ${CYAN}LevelControl${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ attribute device ${CYAN}ColorTemperatureLight${db} cluster ${CYAN}ColorControl${db}`);
    expect(loggerDebugSpy).toHaveBeenCalledWith(`+ attribute device ${CYAN}ExtendedColorLight${db} cluster ${CYAN}ColorControl${db}`);
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(12);
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(0);

    vi.clearAllMocks();
    await haPlatform.onConfigure();
    expect(loggerDebugSpy).toHaveBeenCalledWith(`Configuring state of entity ${CYAN}${lightEntity.entity_id}${db}...`);
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', true, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true); // The state was 'on' at the time of configuration, so it should have been set to true
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(100); // The brightness was 100 at the time of configuration, so it should have been set to 100
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation); // The color mode should be CurrentHueAndCurrentSaturation because the color_mode was hs at the time of configuration
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(250);
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(127); // The hue should be 127 because 180° in HS color mode corresponds to 127 in the ColorControl cluster
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(127); // The saturation should be 127 because 50% in HS color mode corresponds to 127 in the ColorControl cluster
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(0);
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(0);

    vi.clearAllMocks();
    await haPlatform.updateHandler(lightEntity.entity_id, lightState.entity_id, lightState, { ...lightState, state: 'off' });
    expect(setAttributeSpy).toHaveBeenCalledWith(OnOff.id, 'onOff', false, expect.anything());
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false);
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(100);
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(250);
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(127);
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(127);
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(0);
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(0);

    /* ****************** This will test Adaptive Lighting ********************** */
    // In Matter level is 1-254 while in Home Assistant brightness is 1-255

    /* 1) The light is off we send moveToLevel 200 with executeIfOff true */
    vi.clearAllMocks();
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(false);
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevel', getMoveToLevelRequest(200, 0, true) as any);
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false); // The state should remain off because executeIfOff is true
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(200); // The level should change because the light is off and executeIfOff is true
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation); // The color mode should remain unchanged because the command was moveToLevel which should not affect the color mode
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(250);
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(127);
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(127);
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(0);
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(0);
    expect(callServiceSpy).not.toHaveBeenCalled(); // No service call should be made because the light is off
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because we received a command with executeIfOff true while the light was off
    haPlatform.offUpdatedEntities.clear();

    /* 2) The light is off we send moveToColorTemperature 200 with executeIfOff true */
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'colorControl', 'moveToColorTemperature', getMoveToColorTemperatureRequest(200, 0, true) as any);
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false); // The state should remain off because executeIfOff is true
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(200); // The level should not change
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.ColorTemperatureMireds); // The color mode should change to ColorTemperatureMireds because the command was moveToColorTemperature
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(200); // The color temperature should change because the light is off and executeIfOff is true
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(127);
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(127);
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(0);
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(0);
    expect(callServiceSpy).not.toHaveBeenCalled(); // No service call should be made because the light is off
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because we received a command with executeIfOff true while the light was off
    haPlatform.offUpdatedEntities.clear();

    /* 2bis) The light is off we send moveToColorTemperature 200 with executeIfOff true and no min max attributes */
    vi.clearAllMocks();
    lightState.attributes.min_color_temp_kelvin = null;
    lightState.attributes.max_color_temp_kelvin = null;
    haPlatform.ha.hassStates.set(lightState.entity_id, lightState);
    await invokeBehaviorCommand(device, 'colorControl', 'moveToColorTemperature', getMoveToColorTemperatureRequest(200, 0, true) as any);
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false); // The state should remain off because executeIfOff is true
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(200); // The level should not change
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.ColorTemperatureMireds); // The color mode should change to ColorTemperatureMireds because the command was moveToColorTemperature
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(200); // The color temperature should change because the light is off and executeIfOff is true
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(127);
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(127);
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(0);
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(0);
    expect(callServiceSpy).not.toHaveBeenCalled(); // No service call should be made because the light is off
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because we received a command with executeIfOff true while the light was off
    haPlatform.offUpdatedEntities.clear();
    lightState.attributes.min_color_temp_kelvin = 2500;
    lightState.attributes.max_color_temp_kelvin = 6500;
    haPlatform.ha.hassStates.set(lightState.entity_id, lightState);

    /* 3) The light is off we send moveToHue moveToSaturation moveToHueAndSaturation with executeIfOff true */
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'colorControl', 'moveToHue', getMoveToHueRequest(120, 0, true) as any);
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false); // The state should remain off because executeIfOff is true
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(200); // The level should not change
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation); // The color mode should change to CurrentHueAndCurrentSaturation
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(200); // The color temperature should not change
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(120); // The hue should change because the light is off and executeIfOff is true
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(29); // The saturation changed because the colorMode was ColorTemperatureMireds and we sent a moveToHue command that first change colorMode to CurrentHueAndCurrentSaturation converting from color temperature to hue and saturation
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(0); // The color X should not change
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(0); // The color Y should not change
    expect(callServiceSpy).not.toHaveBeenCalled(); // No service call should be made because the light is off
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because we received a command with executeIfOff true while the light was off
    haPlatform.offUpdatedEntities.clear();

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'colorControl', 'moveToSaturation', getMoveToSaturationRequest(100, 0, true) as any);
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false); // The state should remain off because executeIfOff is true
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(200); // The level should not change
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation); // The color mode should change to CurrentHueAndCurrentSaturation
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(200); // The color temperature should not change
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(120); // The hue should not change
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(100); // The saturation should change because the light is off and executeIfOff is true
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(0); // The color X should not change
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(0); // The color Y should not change
    expect(callServiceSpy).not.toHaveBeenCalled(); // No service call should be made because the light is off
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because we received a command with executeIfOff true while the light was off
    haPlatform.offUpdatedEntities.clear();

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'colorControl', 'moveToHueAndSaturation', getMoveToHueAndSaturationRequest(140, 120, 0, true) as any);
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false); // The state should remain off because executeIfOff is true
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(200); // The level should not change
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation); // The color mode should change to CurrentHueAndCurrentSaturation
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(200); // The color temperature should not change
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(140); // The hue should change because the light is off and executeIfOff is true
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(120); // The saturation should change because the light is off and executeIfOff is true
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(0); // The color X should not change
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(0); // The color Y should not change
    expect(callServiceSpy).not.toHaveBeenCalled(); // No service call should be made because the light is off
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because we received a command with executeIfOff true while the light was off
    haPlatform.offUpdatedEntities.clear();

    /* 4) The light is off we send moveToColor 13697 / 41877 with executeIfOff true */
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'colorControl', 'moveToColor', getMoveToColorRequest(13697, 41877, 0, true) as any);
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(false); // The state should remain off because executeIfOff is true
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(200); // The level should not change
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.CurrentXAndCurrentY); // The color mode should change to CurrentXAndCurrentY
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(200); // The color temperature should not change
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(140); // The hue should not change
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(120); // The saturation should not change
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(13697); // The color X should change
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(41877); // The color Y should change
    expect(callServiceSpy).not.toHaveBeenCalled(); // No service call should be made because the light is off
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because we received a command with executeIfOff true while the light was off
    haPlatform.offUpdatedEntities.clear();

    /* 5) The light is off we send moveToLevelWithOnOff 50 (executeIfOff is not used here can be any) to turn on the light: offUpdatedEntities has been cleared */
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'levelControl', 'moveToLevelWithOnOff', getMoveToLevelRequest(50, 0, false) as any);
    expect(device.getAttribute(OnOff.id, 'onOff')).toBe(true); // The state should be on because moveToLevelWithOnOff with level > 1 should turn on the light
    expect(device.getAttribute(LevelControl.id, 'currentLevel')).toBe(50); // The level should change to 50
    expect(device.getAttribute(ColorControl.id, 'colorMode')).toBe(ColorControl.ColorMode.CurrentXAndCurrentY); // The color mode should remain unchanged because the command was moveToLevelWithOnOff which should not affect the color mode
    expect(device.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(200); // The color temperature should remain unchanged because the command was moveToLevelWithOnOff which should not affect the color mode
    expect(device.getAttribute(ColorControl.id, 'currentHue')).toBe(140); // The hue should remain unchanged because the command was moveToLevelWithOnOff which should not affect the color
    expect(device.getAttribute(ColorControl.id, 'currentSaturation')).toBe(120); // The saturation should remain unchanged because the command was moveToLevelWithOnOff which should not affect the color
    expect(device.getAttribute(ColorControl.id, 'currentX')).toBe(13697); // The color X should remain unchanged because the command was moveToLevelWithOnOff which should not affect the color
    expect(device.getAttribute(ColorControl.id, 'currentY')).toBe(41877); // The color Y should remain unchanged because the command was moveToLevelWithOnOff which should not affect the color
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, { brightness: 50 });
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(false); // The entity should be removed from the offUpdatedEntities set because the light was turned on
    haPlatform.offUpdatedEntities.clear();

    /* 6) Cicle: off -> moveToColorTemperature with executeIfOff true -> on */
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(false); // The entity should not be added to the offUpdatedEntities
    await invokeBehaviorCommand(device, 'colorControl', 'moveToColorTemperature', getMoveToColorTemperatureRequest(300, 0, true) as any);
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because the light was off
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {
      brightness: 50,
      color_temp_kelvin: miredsToKelvin(300, 'floor'),
    });
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(false); // The entity should be removed from the offUpdatedEntities set because the light was turned on

    /* 7) Cicle: off -> moveToHueAndSaturation with executeIfOff true -> on */
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(false); // The entity should not be added to the offUpdatedEntities
    await invokeBehaviorCommand(device, 'colorControl', 'moveToHueAndSaturation', getMoveToHueAndSaturationRequest(50, 100, 10, true) as any);
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because the light was off
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {
      brightness: 50,
      hs_color: [71, 39],
    });
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(false); // The entity should be removed from the offUpdatedEntities set because the light was turned on

    /* 8) Cicle: off -> moveToColor with executeIfOff true -> on */
    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'onOff', 'off');
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(false); // The entity should not be added to the offUpdatedEntities
    await invokeBehaviorCommand(device, 'colorControl', 'moveToColor', getMoveToColorRequest(20000, 30000, 10, true) as any);
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(true); // The entity should be added to the offUpdatedEntities set because the light was off
    await invokeBehaviorCommand(device, 'onOff', 'on');
    expect(callServiceSpy).toHaveBeenCalledWith(lightEntity.entity_id.split('.')[0], 'turn_on', lightEntity.entity_id, {
      brightness: 50,
      xy_color: [0.3052, 0.4578],
    });
    expect(haPlatform.offUpdatedEntities.has(lightEntity.entity_id)).toBe(false); // The entity should be removed from the offUpdatedEntities set because the light was turned on

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and warn for a longer then 32 characters individual entity', async () => {
    const sensorEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.long_name',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Longer Than 32 Characters',
    } as unknown as HassEntity;

    const sensorEntityState = {
      entity_id: sensorEntity.entity_id,
      state: '22.5',
      attributes: { state_class: 'measurement', device_class: 'temperature', friendly_name: 'Temperature Sensor Long Name' },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(sensorEntity.entity_id, sensorEntity);
    haPlatform.ha.hassStates.set(sensorEntityState.entity_id, sensorEntityState);

    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);

    await haPlatform.onConfigure();

    expect(loggerWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining(`Individual entity "${CYAN}${sensorEntity.original_name}${wr}" has a name that exceeds Matter’s 32-byte limit`),
    );
    expect(loggerWarnSpy).toHaveBeenCalledWith(expect.stringContaining(`Entities with long names: 1`));

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and not register an individual entity unavailable and restored', async () => {
    const sensorEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.unavailable_restored',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Unavailable',
    } as unknown as HassEntity;

    const sensorEntityState = {
      entity_id: sensorEntity.entity_id,
      state: 'unavailable',
      attributes: { restored: true, state_class: 'measurement', device_class: 'temperature', friendly_name: 'Temperature Sensor Long Name' },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(sensorEntity.entity_id, sensorEntity);
    haPlatform.ha.hassStates.set(sensorEntityState.entity_id, sensorEntityState);

    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(0);
    expect(haPlatform.matterbridgeDevices.size).toBe(0);

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Individual entity ${CYAN}${sensorEntity.entity_id}${db}: state unavailable and restored. Skipping...`));

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and warn for a longer then 32 characters device', async () => {
    await setDebug(false);
    const sensorDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: '560898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Device with long name that exceeds Matter’s 32-character limit',
      name_by_user: null,
    } as unknown as HassDevice;

    const sensorEntity = {
      area_id: null,
      device_id: sensorDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.long_name',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Device Entity',
    } as unknown as HassEntity;

    const sensorEntityState = {
      entity_id: sensorEntity.entity_id,
      state: '22.5',
      attributes: { state_class: 'measurement', device_class: 'temperature', friendly_name: 'Temperature Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(sensorDevice.id, sensorDevice);
    haPlatform.ha.hassEntities.set(sensorEntity.entity_id, sensorEntity);
    haPlatform.ha.hassStates.set(sensorEntityState.entity_id, sensorEntityState);

    haPlatform.config.splitByLabel = '';
    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);

    await haPlatform.onConfigure();

    expect(loggerWarnSpy).toHaveBeenCalledWith(expect.stringContaining(`Device "${CYAN}${sensorDevice.name}${wr}" has a name that exceeds Matter’s 32-byte limit`));
    expect(loggerWarnSpy).toHaveBeenCalledWith(expect.stringContaining(`Devices with long names: 1`));

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and warn for a multibyte device name exceeding 32 UTF-8 bytes', async () => {
    await setDebug(false);
    const sensorDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: '560898f83188759ed7329e97df00ee7c',
      labels: [],
      name: '버튼 - 작은방 (버튼-작은방)123',
      name_by_user: null,
    } as unknown as HassDevice;

    const sensorEntity = {
      area_id: null,
      device_id: sensorDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.long_name_multibyte',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Device Entity',
    } as unknown as HassEntity;

    const sensorEntityState = {
      entity_id: sensorEntity.entity_id,
      state: '22.5',
      attributes: { state_class: 'measurement', device_class: 'temperature', friendly_name: 'Temperature Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(sensorDevice.id, sensorDevice);
    haPlatform.ha.hassEntities.set(sensorEntity.entity_id, sensorEntity);
    haPlatform.ha.hassStates.set(sensorEntityState.entity_id, sensorEntityState);

    haPlatform.config.splitByLabel = '';
    await haPlatform.onStart('Test reason');
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);

    await haPlatform.onConfigure();

    expect(loggerWarnSpy).toHaveBeenCalledWith(expect.stringContaining(`Device "${CYAN}${sensorDevice.name}${wr}" has a name that exceeds Matter’s 32-byte limit (40 bytes)`));
    expect(loggerWarnSpy).toHaveBeenCalledWith(expect.stringContaining(`Devices with long names: 1`));

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and not register a device entity unavailable and restored', async () => {
    const sensorDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: '560898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Device with unavailable and restored entity',
      name_by_user: null,
    } as unknown as HassDevice;

    const sensorEntity = {
      area_id: null,
      device_id: sensorDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.unavailable_restored',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Device Entity',
    } as unknown as HassEntity;

    const sensorEntityState = {
      entity_id: sensorEntity.entity_id,
      state: 'unavailable',
      attributes: { restored: true, state_class: 'measurement', device_class: 'temperature', friendly_name: 'Temperature Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(sensorDevice.id, sensorDevice);
    haPlatform.ha.hassEntities.set(sensorEntity.entity_id, sensorEntity);
    haPlatform.ha.hassStates.set(sensorEntityState.entity_id, sensorEntityState);

    haPlatform.config.splitByLabel = '';
    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(0);
    expect(haPlatform.matterbridgeDevices.size).toBe(0);

    expect(loggerDebugSpy).toHaveBeenCalledWith(
      expect.stringContaining(`Device ${CYAN}${sensorDevice.name}${db} entity ${CYAN}${sensorEntity.entity_id}${db}: state unavailable and restored. Skipping...`),
    );

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and warn for a longer then 32 characters split entity', async () => {
    const sensorDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: '560898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Device with split entity with long name',
      name_by_user: null,
    } as unknown as HassDevice;

    const sensorEntity = {
      area_id: null,
      device_id: sensorDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.long_name',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Split Entity Longer Than 32 Characters',
    } as unknown as HassEntity;

    const sensorEntityState = {
      entity_id: sensorEntity.entity_id,
      state: '22.5',
      attributes: { state_class: 'measurement', device_class: 'temperature', friendly_name: 'Temperature Sensor Long Name' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(sensorDevice.id, sensorDevice);
    haPlatform.ha.hassEntities.set(sensorEntity.entity_id, sensorEntity);
    haPlatform.ha.hassStates.set(sensorEntityState.entity_id, sensorEntityState);

    haPlatform.config.namePostfix = 'Tst';
    haPlatform.config.postfix = 'Tst';
    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    sensorEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';
    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);

    await haPlatform.onConfigure();

    expect(loggerWarnSpy).toHaveBeenCalledWith(expect.stringContaining(`Split entity "${CYAN}${sensorEntity.original_name}${wr}" has a name that exceeds Matter’s 32-byte limit`));

    // Clean the test environment
    haPlatform.config.namePostfix = '';
    haPlatform.config.postfix = '';
    await cleanup();
  });

  it('should call onStart and stop multiple updates for a split entity', async () => {
    const lightDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: '560898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Device with split entity',
      name_by_user: null,
    } as unknown as HassDevice;

    const lightEntity = {
      area_id: null,
      device_id: lightDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'light.multiple_updates',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Split Entity',
    } as unknown as HassEntity;

    const lightEntityState = {
      entity_id: lightEntity.entity_id,
      state: 'off',
      attributes: { supported_color_modes: ['color_temp', 'hs', 'xy'], color_mode: 'color_temp', brightness: 100, color_temp_kelvin: 4000, friendly_name: 'Light Long Name' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(lightDevice.id, lightDevice);
    haPlatform.ha.hassEntities.set(lightEntity.entity_id, lightEntity);
    haPlatform.ha.hassStates.set(lightEntityState.entity_id, lightEntityState);

    haPlatform.config.namePostfix = 'Tst';
    haPlatform.config.postfix = 'Tst';
    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    lightEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';
    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(1);
    expect(haPlatform.matterbridgeDevices.size).toBe(1);

    await haPlatform.onConfigure();

    haPlatform.ha.emit(
      'event',
      null,
      lightEntity.entity_id,
      { ...lightEntityState, state: 'off' },
      { ...lightEntityState, state: 'on', attributes: { ...lightEntityState.attributes, brightness: 150, color_temp_kelvin: 4500 } },
    );
    haPlatform.ha.emit(
      'event',
      null,
      lightEntity.entity_id,
      { ...lightEntityState, state: 'on' },
      { ...lightEntityState, state: 'on', attributes: { ...lightEntityState.attributes, brightness: 200, color_temp_kelvin: 5000 } },
    );
    haPlatform.ha.emit(
      'event',
      null,
      lightEntity.entity_id,
      { ...lightEntityState, state: 'on' },
      { ...lightEntityState, state: 'on', attributes: { ...lightEntityState.attributes, brightness: 250, color_temp_kelvin: 5500 } },
    );
    await flushAsync();

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Stop updating`));

    // Clean the test environment
    haPlatform.config.namePostfix = '';
    haPlatform.config.postfix = '';
    await cleanup();
  });

  it('should call onStart and not register a split entity unavailable and restored', async () => {
    const sensorDevice = {
      area_id: null,
      disabled_by: null,
      entry_type: null,
      id: '560898f83188759ed7329e97df00ee7c',
      labels: [],
      name: 'Device with split entity',
      name_by_user: null,
    } as unknown as HassDevice;

    const sensorEntity = {
      area_id: null,
      device_id: sensorDevice.id,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.long_name',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Split Entity',
    } as unknown as HassEntity;

    const sensorEntityState = {
      entity_id: sensorEntity.entity_id,
      state: 'unavailable',
      attributes: { restored: true, state_class: 'measurement', device_class: 'temperature', friendly_name: 'Temperature Sensor Long Name' },
    } as unknown as HassState;

    haPlatform.ha.hassDevices.set(sensorDevice.id, sensorDevice);
    haPlatform.ha.hassEntities.set(sensorEntity.entity_id, sensorEntity);
    haPlatform.ha.hassStates.set(sensorEntityState.entity_id, sensorEntityState);

    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    sensorEntity.labels = ['split'];
    haPlatform.config.splitByLabel = 'Split';
    await haPlatform.onStart('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(0);
    expect(haPlatform.matterbridgeDevices.size).toBe(0);

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Split entity ${CYAN}${sensorEntity.entity_id}${db}: state unavailable and restored. Skipping...`));

    // Clean the test environment
    await cleanup();
  });

  it('should call onStart and not register an unknown individual entity', async () => {
    await setDebug(false);
    const sensorUnknownEntity = {
      area_id: null,
      device_id: null,
      entity_category: null,
      disabled_by: null,
      entity_id: 'sensor.unknown',
      has_entity_name: true,
      id: '0b25a337cb83edefb1d310450ad2b0ac',
      labels: [],
      name: null,
      original_name: 'Single Entity Unknown',
    } as unknown as HassEntity;

    const sensorUnknownState = {
      entity_id: sensorUnknownEntity.entity_id,
      state: 'unknown',
      attributes: { state_class: 'unknown', device_class: 'unknown', friendly_name: 'Unknown Sensor' },
    } as unknown as HassState;

    haPlatform.ha.hassEntities.set(sensorUnknownEntity.entity_id, sensorUnknownEntity);
    haPlatform.ha.hassStates.set(sensorUnknownState.entity_id, sensorUnknownState);

    // setDebug(true);
    await haPlatform.onStart('Test reason');
    // await wait(100); // Wait for async operations to complete
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(0);
    expect(haPlatform.matterbridgeDevices.size).toBe(0);

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Removing device ${dn}${sensorUnknownEntity.original_name}${db}...`));

    // Clean the test environment
    await cleanup();

    // setDebug(false);
  });

  it('should call onStart and register all split entities', async () => {
    haPlatform.config.enableServerRvc = true;
    const hassDevice = {
      id: '560898f83188759ed7329e97df00ee7c',
      name: 'All Domain Device',
      disabled_by: null,
    } as unknown as HassDevice;
    haPlatform.ha.hassDevices.set(hassDevice.id, hassDevice);

    const entities: [HassEntity, HassState][] = [
      // controls
      [switchEntity, switchState],
      [lightOnOffEntity, lightOnOffState],
      [lightDimmerEntity, lightDimmerState],
      [lightCtEntity, lightCtState],
      [lockEntity, lockState],
      [valveEntity, valveState],
      [vacuumEntity, vacuumState],
      [fanEntity, fanState],
      [fanCompleteEntity, fanCompleteState],
      [climateEntity, climateState],
      [climateHeatEntity, climateHeatState],
      [climateCoolEntity, climateCoolState],
      // sensor
      [batteryLevelEntity, batteryLevelState],
      [batteryVoltageEntity, batteryVoltageState],
      [temperatureEntity, temperatureState],
      [humidityEntity, humidityState],
      [pressureEntity, pressureState],
      [atmosphericPressureEntity, atmosphericPressureState],
      [illuminanceEntity, illuminanceState],
      [energyEntity, energyState],
      [powerEntity, powerState],
      [currentEntity, currentState],
      [voltageEntity, voltageState],
      [aqiEntity, aqiState],
      [vocEntity, vocState],
      [vocPartsEntity, vocPartsState],
      [co2Entity, co2State],
      [coSensorEntity, coSensorState],
      [no2Entity, no2State],
      [ozoneEntity, ozoneState],
      [formaldehydeEntity, formaldehydeState],
      [radonEntity, radonState],
      [pm1Entity, pm1State],
      [pm25Entity, pm25State],
      [pm10Entity, pm10State],
      // binary_sensor
      [batteryLowEntity, batteryLowState],
      [contactEntity, contactState],
      [windowEntity, windowState],
      [garageDoorEntity, garageDoorState],
      [vibrationEntity, vibrationState],
      [coldEntity, coldState],
      [moistureEntity, moistureState],
      [occupancyEntity, occupancyState],
      [motionEntity, motionState],
      [presenceEntity, presenceStateMulti],
      [smokeEntity, smokeStateMulti],
      [coEntity, coStateMulti],
      // event
      [buttonEntity, buttonState],
    ];
    for (const [e, s] of entities) {
      haPlatform.ha.hassEntities.set(e.entity_id, { ...e, device_id: hassDevice.id, disabled_by: null, labels: ['split'] });
      haPlatform.ha.hassStates.set(s.entity_id, s);
    }
    haPlatform.ha.hassLabels.set('split', { label_id: 'split', name: 'Split' } as HassLabel);
    haPlatform.config.splitByLabel = 'Split';

    // setDebug(true);

    // @ts-expect-error accessing private member for testing
    await haPlatform.checkEndpointNumbers();
    vi.clearAllMocks();

    await haPlatform.onStart('Test reason');
    await flushAsync(undefined, undefined, 100); // ensure all split entity devices created
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(entities.length);
    expect(haPlatform.matterbridgeDevices.size).toBe(entities.length);
    expect(aggregator.parts.size).toBe(entities.length);
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(47); // switch(3) + lightOnOff(12) + lightDimmer(12) + lightCt(12) + lock(2) + valve(2) + vacuum(4) + fan(0) + climate(0)
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(13); // fan(2) + fanComplete(4) + climateHeatCool(3) + climateHeat(2) + climateCool(2)

    for (const device of haPlatform.matterbridgeDevices.values()) {
      expect(device.getChildEndpoints().length).toBe(0); // No child endpoints for individual entities. All remapped to main.
    }
    expect(haPlatform.matterbridgeDevices.get(contactEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // Contact Sensor: true = closed or contact, false = open or no contact
    expect(addClusterServerBooleanStateSpy).toHaveBeenCalledWith(contactEntity.entity_id, false);

    // No warnings or errors
    expect(loggerWarnSpy).not.toHaveBeenCalled();
    expect(loggerErrorSpy).not.toHaveBeenCalled();
    expect(loggerFatalSpy).not.toHaveBeenCalled();
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.WARN, expect.anything());
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.anything());
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.FATAL, expect.anything());

    // @ts-expect-error accessing private member for testing
    await haPlatform.checkEndpointNumbers();
    vi.clearAllMocks();

    haPlatform.batteryVoltageEntities.clear();
    haPlatform.batteryVoltageEntities.add(batteryVoltageEntity.entity_id); // Is mixed here so we set manually
    await haPlatform.onConfigure();
    expect(setAttributeSpy.mock.calls.length).toBeGreaterThanOrEqual(entities.length);

    // No warnings or errors
    expect(loggerWarnSpy).not.toHaveBeenCalled();
    expect(loggerErrorSpy).not.toHaveBeenCalled();
    expect(loggerFatalSpy).not.toHaveBeenCalled();
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.WARN, expect.anything());
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.anything());
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.FATAL, expect.anything());

    // binary_sensor entities
    expect(haPlatform.matterbridgeDevices.get(batteryLowEntity.entity_id)?.getAttribute(PowerSource.id, 'batChargeLevel')).toBe(PowerSource.BatChargeLevel.Critical); // Battery Low: true = low, false = normal
    expect(haPlatform.matterbridgeDevices.get(contactEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // Contact Sensor: true = closed or contact, false = open or no contact
    expect(haPlatform.matterbridgeDevices.get(windowEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // window open -> false
    expect(haPlatform.matterbridgeDevices.get(garageDoorEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(true); // garage door closed -> true
    expect(haPlatform.matterbridgeDevices.get(vibrationEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(true); // vibration off -> true (no vibration)
    expect(haPlatform.matterbridgeDevices.get(coldEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // cold off -> false
    expect(haPlatform.matterbridgeDevices.get(moistureEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // moisture off -> false
    expect(haPlatform.matterbridgeDevices.get(occupancyEntity.entity_id)?.getAttribute(OccupancySensing.id, 'occupancy')).toEqual({ occupied: false });
    expect(haPlatform.matterbridgeDevices.get(motionEntity.entity_id)?.getAttribute(OccupancySensing.id, 'occupancy')).toEqual({ occupied: false });
    expect(haPlatform.matterbridgeDevices.get(presenceEntity.entity_id)?.getAttribute(OccupancySensing.id, 'occupancy')).toEqual({ occupied: false });
    expect(haPlatform.matterbridgeDevices.get(smokeEntity.entity_id)?.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Normal);
    expect(haPlatform.matterbridgeDevices.get(coEntity.entity_id)?.getAttribute(SmokeCoAlarm.id, 'coState')).toBe(SmokeCoAlarm.AlarmState.Normal);

    // sensor entities
    expect(haPlatform.matterbridgeDevices.get(batteryLevelEntity.entity_id)?.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(170); // 85% *2
    expect(haPlatform.matterbridgeDevices.get(batteryVoltageEntity.entity_id)?.getAttribute(PowerSource.id, 'batVoltage')).toBe(3700); // 3.7V -> 3700mV
    expect(haPlatform.matterbridgeDevices.get(temperatureEntity.entity_id)?.getAttribute(TemperatureMeasurement.id, 'measuredValue')).toBe(2260); // 22.6C *100
    expect(haPlatform.matterbridgeDevices.get(humidityEntity.entity_id)?.getAttribute(RelativeHumidityMeasurement.id, 'measuredValue')).toBe(5630); // 56.3% *100
    expect(haPlatform.matterbridgeDevices.get(pressureEntity.entity_id)?.getAttribute(PressureMeasurement.id, 'measuredValue')).toBe(1013);
    expect(haPlatform.matterbridgeDevices.get(atmosphericPressureEntity.entity_id)?.getAttribute(PressureMeasurement.id, 'measuredValue')).toBe(1013);
    expect(haPlatform.matterbridgeDevices.get(illuminanceEntity.entity_id)?.getAttribute(IlluminanceMeasurement.id, 'measuredValue')).toBe(26990);
    // PowerEnergy block
    expect(haPlatform.matterbridgeDevices.get(energyEntity.entity_id)?.getAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyImported')).toEqual({
      energy: 12340000,
    });
    expect(haPlatform.matterbridgeDevices.get(powerEntity.entity_id)?.getAttribute(ElectricalPowerMeasurement.id, 'activePower')).toBe(100000);
    expect(haPlatform.matterbridgeDevices.get(currentEntity.entity_id)?.getAttribute(ElectricalPowerMeasurement.id, 'activeCurrent')).toBe(500);
    expect(haPlatform.matterbridgeDevices.get(voltageEntity.entity_id)?.getAttribute(ElectricalPowerMeasurement.id, 'voltage')).toBe(230000);
    // Air quality block
    expect(haPlatform.matterbridgeDevices.get(aqiEntity.entity_id)?.getAttribute(AirQuality.id, 'airQuality')).toBe(AirQuality.AirQualityEnum.Fair);
    expect(haPlatform.matterbridgeDevices.get(vocEntity.entity_id)?.getAttribute(TotalVolatileOrganicCompoundsConcentrationMeasurement.id, 'measuredValue')).toBe(100);
    expect(haPlatform.matterbridgeDevices.get(vocPartsEntity.entity_id)?.getAttribute(TotalVolatileOrganicCompoundsConcentrationMeasurement.id, 'measuredValue')).toBe(150);
    expect(haPlatform.matterbridgeDevices.get(co2Entity.entity_id)?.getAttribute(CarbonDioxideConcentrationMeasurement.id, 'measuredValue')).toBe(600);
    expect(haPlatform.matterbridgeDevices.get(coSensorEntity.entity_id)?.getAttribute(CarbonMonoxideConcentrationMeasurement.id, 'measuredValue')).toBe(30);
    expect(haPlatform.matterbridgeDevices.get(no2Entity.entity_id)?.getAttribute(NitrogenDioxideConcentrationMeasurement.id, 'measuredValue')).toBe(15);
    expect(haPlatform.matterbridgeDevices.get(ozoneEntity.entity_id)?.getAttribute(OzoneConcentrationMeasurement.id, 'measuredValue')).toBe(5);
    expect(haPlatform.matterbridgeDevices.get(formaldehydeEntity.entity_id)?.getAttribute(FormaldehydeConcentrationMeasurement.id, 'measuredValue')).toBe(2);
    expect(haPlatform.matterbridgeDevices.get(radonEntity.entity_id)?.getAttribute(RadonConcentrationMeasurement.id, 'measuredValue')).toBe(50);
    expect(haPlatform.matterbridgeDevices.get(pm1Entity.entity_id)?.getAttribute(Pm1ConcentrationMeasurement.id, 'measuredValue')).toBe(5);
    expect(haPlatform.matterbridgeDevices.get(pm25Entity.entity_id)?.getAttribute(Pm25ConcentrationMeasurement.id, 'measuredValue')).toBe(12);
    expect(haPlatform.matterbridgeDevices.get(pm10Entity.entity_id)?.getAttribute(Pm10ConcentrationMeasurement.id, 'measuredValue')).toBe(20);

    // control entities
    expect(haPlatform.matterbridgeDevices.get(switchEntity.entity_id)?.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(haPlatform.matterbridgeDevices.get(lightOnOffEntity.entity_id)?.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(haPlatform.matterbridgeDevices.get(lightDimmerEntity.entity_id)?.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(haPlatform.matterbridgeDevices.get(lightDimmerEntity.entity_id)?.getAttribute(LevelControl.id, 'currentLevel')).toBe(149); // brightness 150 -> ~149
    expect(haPlatform.matterbridgeDevices.get(lightCtEntity.entity_id)?.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(haPlatform.matterbridgeDevices.get(lightCtEntity.entity_id)?.getAttribute(LevelControl.id, 'currentLevel')).toBe(100); // brightness 150 -> ~149
    expect(haPlatform.matterbridgeDevices.get(lightCtEntity.entity_id)?.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(500);
    expect(haPlatform.matterbridgeDevices.get(lockEntity.entity_id)?.getAttribute(DoorLock.id, 'lockState')).toBe(DoorLock.LockState.Locked);
    expect(haPlatform.matterbridgeDevices.get(valveEntity.entity_id)?.getAttribute(ValveConfigurationAndControl.id, 'currentState')).toBe(
      ValveConfigurationAndControl.ValveState.Open,
    );
    expect(haPlatform.matterbridgeDevices.get(valveEntity.entity_id)?.getAttribute(ValveConfigurationAndControl.id, 'currentLevel')).toBe(50);
    expect(haPlatform.matterbridgeDevices.get(vacuumEntity.entity_id)?.getAttribute(RvcRunMode.id, 'currentMode')).toBe(1); // idle/docked
    expect(haPlatform.matterbridgeDevices.get(vacuumEntity.entity_id)?.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.Docked);
    expect(haPlatform.matterbridgeDevices.get(fanEntity.entity_id)?.getAttribute(FanControl.id, 'fanMode')).toBe(FanControl.FanMode.Auto);
    expect(haPlatform.matterbridgeDevices.get(fanEntity.entity_id)?.getAttribute(FanControl.id, 'percentCurrent')).toBe(50);
    expect(haPlatform.matterbridgeDevices.get(fanCompleteEntity.entity_id)?.getAttribute(FanControl.id, 'fanMode')).toBe(FanControl.FanMode.Auto);
    expect(haPlatform.matterbridgeDevices.get(fanCompleteEntity.entity_id)?.getAttribute(FanControl.id, 'percentCurrent')).toBe(50);
    expect(haPlatform.matterbridgeDevices.get(fanCompleteEntity.entity_id)?.getAttribute(FanControl.id, 'airflowDirection')).toBe(FanControl.AirflowDirection.Forward);
    expect(haPlatform.matterbridgeDevices.get(fanCompleteEntity.entity_id)?.getAttribute(FanControl.id, 'rockSetting')).toEqual({
      rockLeftRight: false,
      rockRound: true,
      rockUpDown: false,
    });
    expect(haPlatform.matterbridgeDevices.get(climateEntity.entity_id)?.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Auto);
    expect(haPlatform.matterbridgeDevices.get(climateEntity.entity_id)?.getAttribute(Thermostat.id, 'occupiedHeatingSetpoint')).toBe(2000);
    expect(haPlatform.matterbridgeDevices.get(climateEntity.entity_id)?.getAttribute(Thermostat.id, 'occupiedCoolingSetpoint')).toBe(2400);
    expect(haPlatform.matterbridgeDevices.get(climateEntity.entity_id)?.getAttribute(Thermostat.id, 'localTemperature')).toBe(2200);
    expect(haPlatform.matterbridgeDevices.get(climateHeatEntity.entity_id)?.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Heat);
    expect(haPlatform.matterbridgeDevices.get(climateHeatEntity.entity_id)?.getAttribute(Thermostat.id, 'occupiedHeatingSetpoint')).toBe(2000);
    expect(haPlatform.matterbridgeDevices.get(climateHeatEntity.entity_id)?.getAttribute(Thermostat.id, 'localTemperature')).toBe(2200);
    expect(haPlatform.matterbridgeDevices.get(climateCoolEntity.entity_id)?.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Cool);
    expect(haPlatform.matterbridgeDevices.get(climateCoolEntity.entity_id)?.getAttribute(Thermostat.id, 'occupiedCoolingSetpoint')).toBe(2000);
    expect(haPlatform.matterbridgeDevices.get(climateCoolEntity.entity_id)?.getAttribute(Thermostat.id, 'localTemperature')).toBe(1800);

    // Clean the test environment
    await cleanup();

    // setDebug(false);
  }, 30000);

  it('should call onStart and register all individual entities', async () => {
    haPlatform.config.enableServerRvc = true;
    const entities: [HassEntity, HassState][] = [
      // controls
      [switchEntity, switchState],
      [lightOnOffEntity, lightOnOffState],
      [lightDimmerEntity, lightDimmerState],
      [lightCtEntity, lightCtState],
      [lockEntity, lockState],
      [valveEntity, valveState],
      [vacuumEntity, vacuumState],
      [fanEntity, fanState],
      [fanCompleteEntity, fanCompleteState],
      [climateEntity, climateState],
      [climateHeatEntity, climateHeatState],
      [climateCoolEntity, climateCoolState],
      // sensor
      [batteryLevelEntity, batteryLevelState],
      [batteryVoltageEntity, batteryVoltageState],
      [temperatureEntity, temperatureState],
      [humidityEntity, humidityState],
      [pressureEntity, pressureState],
      [atmosphericPressureEntity, atmosphericPressureState],
      [illuminanceEntity, illuminanceState],
      [energyEntity, energyState],
      [powerEntity, powerState],
      [currentEntity, currentState],
      [voltageEntity, voltageState],
      [aqiEntity, aqiState],
      [vocEntity, vocState],
      [vocPartsEntity, vocPartsState],
      [co2Entity, co2State],
      [coSensorEntity, coSensorState],
      [no2Entity, no2State],
      [ozoneEntity, ozoneState],
      [formaldehydeEntity, formaldehydeState],
      [radonEntity, radonState],
      [pm1Entity, pm1State],
      [pm25Entity, pm25State],
      [pm10Entity, pm10State],
      // binary_sensor
      [batteryLowEntity, batteryLowState],
      [contactEntity, contactState],
      [windowEntity, windowState],
      [garageDoorEntity, garageDoorState],
      [vibrationEntity, vibrationState],
      [coldEntity, coldState],
      [moistureEntity, moistureState],
      [occupancyEntity, occupancyState],
      [motionEntity, motionState],
      [presenceEntity, presenceStateMulti],
      [smokeEntity, smokeStateMulti],
      [coEntity, coStateMulti],
      // event
      [buttonEntity, buttonState],
    ];
    for (const [e, s] of entities) {
      haPlatform.ha.hassEntities.set(e.entity_id, { ...e, device_id: null, disabled_by: null });
      haPlatform.ha.hassStates.set(s.entity_id, s);
    }

    // setDebug(true);
    // @ts-expect-error accessing private member for testing
    await haPlatform.checkEndpointNumbers();
    vi.clearAllMocks();

    await haPlatform.onStart('Test reason');
    await flushAsync(undefined, undefined, 100); // ensure all split entity devices created
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(mockMatterbridge.addBridgedEndpoint).toHaveBeenCalledTimes(entities.length);
    expect(haPlatform.matterbridgeDevices.size).toBe(entities.length);
    expect(aggregator.parts.size).toBe(entities.length);
    expect(addCommandHandlerSpy).toHaveBeenCalledTimes(47); // switch(3) + lightOnOff(12) + lightDimmer(12) + lightCt(12) + lock(2) + valve(2) + vacuum(4) + fan(0) + climate(0)
    expect(subscribeAttributeSpy).toHaveBeenCalledTimes(13); // fan(2) + fanComplete(4) + climateHeatCool(3) + climateHeat(2) + climateCool(2)

    for (const device of haPlatform.matterbridgeDevices.values()) {
      expect(device.getChildEndpoints().length).toBe(0); // No child endpoints for individual entities. All remapped to main.
    }
    expect(haPlatform.matterbridgeDevices.get(contactEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // Contact Sensor: true = closed or contact, false = open or no contact
    expect(addClusterServerBooleanStateSpy).toHaveBeenCalledWith(contactEntity.entity_id, false);

    // No warnings or errors
    expect(loggerWarnSpy).not.toHaveBeenCalledTimes(3); // 3 warnings for split entities should be called for individual entities
    expect(loggerErrorSpy).not.toHaveBeenCalled();
    expect(loggerFatalSpy).not.toHaveBeenCalled();

    // @ts-expect-error accessing private member for testing
    await haPlatform.checkEndpointNumbers();
    vi.clearAllMocks();
    haPlatform.batteryVoltageEntities.clear();
    haPlatform.batteryVoltageEntities.add(batteryVoltageEntity.entity_id); // Is mixed here so we set manually
    await haPlatform.onConfigure();
    expect(setAttributeSpy.mock.calls.length).toBeGreaterThanOrEqual(entities.length);

    // No warnings or errors
    expect(loggerWarnSpy).not.toHaveBeenCalled();
    expect(loggerErrorSpy).not.toHaveBeenCalled();
    expect(loggerFatalSpy).not.toHaveBeenCalled();
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.WARN, expect.anything());
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.anything());
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.FATAL, expect.anything());

    // binary_sensor entities
    expect(haPlatform.matterbridgeDevices.get(batteryLowEntity.entity_id)?.getAttribute(PowerSource.id, 'batChargeLevel')).toBe(PowerSource.BatChargeLevel.Critical); // Battery Low: true = low, false = normal
    expect(haPlatform.matterbridgeDevices.get(contactEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // Contact Sensor: true = closed or contact, false = open or no contact
    expect(haPlatform.matterbridgeDevices.get(windowEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // window open -> false
    expect(haPlatform.matterbridgeDevices.get(garageDoorEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(true); // garage door closed -> true
    expect(haPlatform.matterbridgeDevices.get(vibrationEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(true); // vibration off -> true (no vibration)
    expect(haPlatform.matterbridgeDevices.get(coldEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // cold off -> false
    expect(haPlatform.matterbridgeDevices.get(moistureEntity.entity_id)?.getAttribute(BooleanState.id, 'stateValue')).toBe(false); // moisture off -> false
    expect(haPlatform.matterbridgeDevices.get(occupancyEntity.entity_id)?.getAttribute(OccupancySensing.id, 'occupancy')).toEqual({ occupied: false });
    expect(haPlatform.matterbridgeDevices.get(motionEntity.entity_id)?.getAttribute(OccupancySensing.id, 'occupancy')).toEqual({ occupied: false });
    expect(haPlatform.matterbridgeDevices.get(presenceEntity.entity_id)?.getAttribute(OccupancySensing.id, 'occupancy')).toEqual({ occupied: false });
    expect(haPlatform.matterbridgeDevices.get(smokeEntity.entity_id)?.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Normal);
    expect(haPlatform.matterbridgeDevices.get(coEntity.entity_id)?.getAttribute(SmokeCoAlarm.id, 'coState')).toBe(SmokeCoAlarm.AlarmState.Normal);

    // sensor entities
    expect(haPlatform.matterbridgeDevices.get(batteryLevelEntity.entity_id)?.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(170); // 85% *2
    expect(haPlatform.matterbridgeDevices.get(batteryVoltageEntity.entity_id)?.getAttribute(PowerSource.id, 'batVoltage')).toBe(3700); // 3.7V -> 3700mV
    expect(haPlatform.matterbridgeDevices.get(temperatureEntity.entity_id)?.getAttribute(TemperatureMeasurement.id, 'measuredValue')).toBe(2260); // 22.6C *100
    expect(haPlatform.matterbridgeDevices.get(humidityEntity.entity_id)?.getAttribute(RelativeHumidityMeasurement.id, 'measuredValue')).toBe(5630); // 56.3% *100
    expect(haPlatform.matterbridgeDevices.get(pressureEntity.entity_id)?.getAttribute(PressureMeasurement.id, 'measuredValue')).toBe(1013);
    expect(haPlatform.matterbridgeDevices.get(atmosphericPressureEntity.entity_id)?.getAttribute(PressureMeasurement.id, 'measuredValue')).toBe(1013);
    expect(haPlatform.matterbridgeDevices.get(illuminanceEntity.entity_id)?.getAttribute(IlluminanceMeasurement.id, 'measuredValue')).toBe(26990);
    // PowerEnergy block
    expect(haPlatform.matterbridgeDevices.get(energyEntity.entity_id)?.getAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyImported')).toEqual({
      energy: 12340000,
    });
    expect(haPlatform.matterbridgeDevices.get(powerEntity.entity_id)?.getAttribute(ElectricalPowerMeasurement.id, 'activePower')).toBe(100000);
    expect(haPlatform.matterbridgeDevices.get(currentEntity.entity_id)?.getAttribute(ElectricalPowerMeasurement.id, 'activeCurrent')).toBe(500);
    expect(haPlatform.matterbridgeDevices.get(voltageEntity.entity_id)?.getAttribute(ElectricalPowerMeasurement.id, 'voltage')).toBe(230000);
    // Air quality block
    expect(haPlatform.matterbridgeDevices.get(aqiEntity.entity_id)?.getAttribute(AirQuality.id, 'airQuality')).toBe(AirQuality.AirQualityEnum.Fair);
    expect(haPlatform.matterbridgeDevices.get(vocEntity.entity_id)?.getAttribute(TotalVolatileOrganicCompoundsConcentrationMeasurement.id, 'measuredValue')).toBe(100);
    expect(haPlatform.matterbridgeDevices.get(vocPartsEntity.entity_id)?.getAttribute(TotalVolatileOrganicCompoundsConcentrationMeasurement.id, 'measuredValue')).toBe(150);
    expect(haPlatform.matterbridgeDevices.get(co2Entity.entity_id)?.getAttribute(CarbonDioxideConcentrationMeasurement.id, 'measuredValue')).toBe(600);
    expect(haPlatform.matterbridgeDevices.get(coSensorEntity.entity_id)?.getAttribute(CarbonMonoxideConcentrationMeasurement.id, 'measuredValue')).toBe(30);
    expect(haPlatform.matterbridgeDevices.get(no2Entity.entity_id)?.getAttribute(NitrogenDioxideConcentrationMeasurement.id, 'measuredValue')).toBe(15);
    expect(haPlatform.matterbridgeDevices.get(ozoneEntity.entity_id)?.getAttribute(OzoneConcentrationMeasurement.id, 'measuredValue')).toBe(5);
    expect(haPlatform.matterbridgeDevices.get(formaldehydeEntity.entity_id)?.getAttribute(FormaldehydeConcentrationMeasurement.id, 'measuredValue')).toBe(2);
    expect(haPlatform.matterbridgeDevices.get(radonEntity.entity_id)?.getAttribute(RadonConcentrationMeasurement.id, 'measuredValue')).toBe(50);
    expect(haPlatform.matterbridgeDevices.get(pm1Entity.entity_id)?.getAttribute(Pm1ConcentrationMeasurement.id, 'measuredValue')).toBe(5);
    expect(haPlatform.matterbridgeDevices.get(pm25Entity.entity_id)?.getAttribute(Pm25ConcentrationMeasurement.id, 'measuredValue')).toBe(12);
    expect(haPlatform.matterbridgeDevices.get(pm10Entity.entity_id)?.getAttribute(Pm10ConcentrationMeasurement.id, 'measuredValue')).toBe(20);

    // control entities
    expect(haPlatform.matterbridgeDevices.get(switchEntity.entity_id)?.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(haPlatform.matterbridgeDevices.get(lightOnOffEntity.entity_id)?.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(haPlatform.matterbridgeDevices.get(lightDimmerEntity.entity_id)?.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(haPlatform.matterbridgeDevices.get(lightDimmerEntity.entity_id)?.getAttribute(LevelControl.id, 'currentLevel')).toBe(149); // brightness 150 -> ~149
    expect(haPlatform.matterbridgeDevices.get(lightCtEntity.entity_id)?.getAttribute(OnOff.id, 'onOff')).toBe(true);
    expect(haPlatform.matterbridgeDevices.get(lightCtEntity.entity_id)?.getAttribute(LevelControl.id, 'currentLevel')).toBe(100); // brightness 150 -> ~149
    expect(haPlatform.matterbridgeDevices.get(lightCtEntity.entity_id)?.getAttribute(ColorControl.id, 'colorTemperatureMireds')).toBe(500);
    expect(haPlatform.matterbridgeDevices.get(lockEntity.entity_id)?.getAttribute(DoorLock.id, 'lockState')).toBe(DoorLock.LockState.Locked);
    expect(haPlatform.matterbridgeDevices.get(valveEntity.entity_id)?.getAttribute(ValveConfigurationAndControl.id, 'currentState')).toBe(
      ValveConfigurationAndControl.ValveState.Open,
    );
    expect(haPlatform.matterbridgeDevices.get(valveEntity.entity_id)?.getAttribute(ValveConfigurationAndControl.id, 'currentLevel')).toBe(50);
    expect(haPlatform.matterbridgeDevices.get(vacuumEntity.entity_id)?.getAttribute(RvcRunMode.id, 'currentMode')).toBe(1); // idle/docked
    expect(haPlatform.matterbridgeDevices.get(vacuumEntity.entity_id)?.getAttribute(RvcOperationalState.id, 'operationalState')).toBe(RvcOperationalState.OperationalState.Docked);
    expect(haPlatform.matterbridgeDevices.get(fanEntity.entity_id)?.getAttribute(FanControl.id, 'fanMode')).toBe(FanControl.FanMode.Auto);
    expect(haPlatform.matterbridgeDevices.get(fanEntity.entity_id)?.getAttribute(FanControl.id, 'percentCurrent')).toBe(50);
    expect(haPlatform.matterbridgeDevices.get(fanCompleteEntity.entity_id)?.getAttribute(FanControl.id, 'fanMode')).toBe(FanControl.FanMode.Auto);
    expect(haPlatform.matterbridgeDevices.get(fanCompleteEntity.entity_id)?.getAttribute(FanControl.id, 'percentCurrent')).toBe(50);
    expect(haPlatform.matterbridgeDevices.get(fanCompleteEntity.entity_id)?.getAttribute(FanControl.id, 'airflowDirection')).toBe(FanControl.AirflowDirection.Forward);
    expect(haPlatform.matterbridgeDevices.get(fanCompleteEntity.entity_id)?.getAttribute(FanControl.id, 'rockSetting')).toEqual({
      rockLeftRight: false,
      rockRound: true,
      rockUpDown: false,
    });
    expect(haPlatform.matterbridgeDevices.get(climateEntity.entity_id)?.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Auto);
    expect(haPlatform.matterbridgeDevices.get(climateEntity.entity_id)?.getAttribute(Thermostat.id, 'occupiedHeatingSetpoint')).toBe(2000);
    expect(haPlatform.matterbridgeDevices.get(climateEntity.entity_id)?.getAttribute(Thermostat.id, 'occupiedCoolingSetpoint')).toBe(2400);
    expect(haPlatform.matterbridgeDevices.get(climateEntity.entity_id)?.getAttribute(Thermostat.id, 'localTemperature')).toBe(2200);
    expect(haPlatform.matterbridgeDevices.get(climateHeatEntity.entity_id)?.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Heat);
    expect(haPlatform.matterbridgeDevices.get(climateHeatEntity.entity_id)?.getAttribute(Thermostat.id, 'occupiedHeatingSetpoint')).toBe(2000);
    expect(haPlatform.matterbridgeDevices.get(climateHeatEntity.entity_id)?.getAttribute(Thermostat.id, 'localTemperature')).toBe(2200);
    expect(haPlatform.matterbridgeDevices.get(climateCoolEntity.entity_id)?.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Cool);
    expect(haPlatform.matterbridgeDevices.get(climateCoolEntity.entity_id)?.getAttribute(Thermostat.id, 'occupiedCoolingSetpoint')).toBe(2000);
    expect(haPlatform.matterbridgeDevices.get(climateCoolEntity.entity_id)?.getAttribute(Thermostat.id, 'localTemperature')).toBe(1800);

    // Clean the test environment
    await cleanup();

    // setDebug(false);
  }, 30000);

  it('should call onConfigure', async () => {
    await haPlatform.onConfigure();
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Configuring platform ${mockConfig.name}...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Platform ${mockConfig.name} configured successfully`);
  });

  it('should call onShutdown with reason', async () => {
    await haPlatform.onShutdown('Test reason');
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Shutting down platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerInfoSpy).toHaveBeenCalledWith(`Home Assistant connection closed`);
  });

  test('close the server node', async () => {
    expect(server).toBeDefined();
    // Stop or flush the server node depending on the create-only mode
    if (MATTER_CREATE_ONLY) await flushServerNode();
    else await stopServerNode();
  });
});

// binary_sensor
const batteryLowEntity = {
  device_id: null,
  entity_id: 'binary_sensor.battery_low',
  id: 'battery-low-entity-id',
  name: 'Battery Low Sensor',
} as unknown as HassEntity;
const batteryLowState = {
  entity_id: batteryLowEntity.entity_id,
  state: 'on', // 'on' = battery low, 'off' = battery okay
  attributes: { device_class: 'battery', friendly_name: batteryLowEntity.name },
} as unknown as HassState;

const contactEntity = {
  device_id: null,
  entity_id: 'binary_sensor.door_contact',
  id: '0b25a337cb83edefb1d310450ad2b0ac',
  name: 'Single Entity Contact Sensor',
} as unknown as HassEntity;
const contactState = {
  entity_id: contactEntity.entity_id,
  state: 'on', // 'on' for open, 'off' for closed
  attributes: { device_class: 'door', friendly_name: contactEntity.name },
} as unknown as HassState;

const windowEntity = {
  device_id: null,
  entity_id: 'binary_sensor.window_contact',
  id: 'window-entity-id',
  name: 'Window Contact Sensor',
} as unknown as HassEntity;
const windowState = {
  entity_id: windowEntity.entity_id,
  state: 'on', // 'on' = open, 'off' = closed
  attributes: { device_class: 'window', friendly_name: windowEntity.name },
} as unknown as HassState;

const garageDoorEntity = {
  device_id: null,
  entity_id: 'binary_sensor.garage_door_contact',
  id: 'garage-door-entity-id',
  name: 'Garage Door Sensor',
} as unknown as HassEntity;
const garageDoorState = {
  entity_id: garageDoorEntity.entity_id,
  state: 'off', // 'on' = open, 'off' = closed
  attributes: { device_class: 'garage_door', friendly_name: garageDoorEntity.name },
} as unknown as HassState;

const vibrationEntity = {
  device_id: null,
  entity_id: 'binary_sensor.vibration_sensor',
  id: 'vibration-entity-id',
  name: 'Vibration Sensor',
} as unknown as HassEntity;
const vibrationState = {
  entity_id: vibrationEntity.entity_id,
  state: 'off', // 'on' = vibration detected
  attributes: { device_class: 'vibration', friendly_name: vibrationEntity.name },
} as unknown as HassState;

const coldEntity = {
  device_id: null,
  entity_id: 'binary_sensor.cold_sensor',
  id: 'cold-entity-id',
  name: 'Cold Sensor',
} as unknown as HassEntity;
const coldState = {
  entity_id: coldEntity.entity_id,
  state: 'off', // 'on' = cold condition
  attributes: { device_class: 'cold', friendly_name: coldEntity.name },
} as unknown as HassState;

const moistureEntity = {
  device_id: null,
  entity_id: 'binary_sensor.moisture_sensor',
  id: 'moisture-entity-id',
  name: 'Moisture Sensor',
} as unknown as HassEntity;
const moistureState = {
  entity_id: moistureEntity.entity_id,
  state: 'off', // 'on' = moisture/leak detected
  attributes: { device_class: 'moisture', friendly_name: moistureEntity.name },
} as unknown as HassState;

const occupancyEntity = {
  device_id: null,
  entity_id: 'binary_sensor.occupancy_sensor',
  id: 'occupancy-entity-id',
  name: 'Occupancy Sensor',
} as unknown as HassEntity;
const occupancyState = {
  entity_id: occupancyEntity.entity_id,
  state: 'off', // 'on' = occupied
  attributes: { device_class: 'occupancy', friendly_name: occupancyEntity.name },
} as unknown as HassState;

const motionEntity = {
  device_id: null,
  entity_id: 'binary_sensor.motion_sensor',
  id: 'motion-entity-id',
  name: 'Motion Sensor',
} as unknown as HassEntity;
const motionState = {
  entity_id: motionEntity.entity_id,
  state: 'off', // 'on' = motion detected
  attributes: { device_class: 'motion', friendly_name: motionEntity.name },
} as unknown as HassState;

const presenceEntity = {
  device_id: null,
  entity_id: 'binary_sensor.presence_sensor',
  id: 'presence-entity-id',
  name: 'Presence Sensor',
} as unknown as HassEntity;
const presenceStateMulti = {
  entity_id: presenceEntity.entity_id,
  state: 'off', // 'on' = presence detected
  attributes: { device_class: 'presence', friendly_name: presenceEntity.name },
} as unknown as HassState;

const smokeEntity = {
  device_id: null,
  entity_id: 'binary_sensor.smoke_alarm',
  id: 'smoke-entity-id',
  name: 'Smoke Alarm',
} as unknown as HassEntity;
const smokeStateMulti = {
  entity_id: smokeEntity.entity_id,
  state: 'off', // 'on' = smoke detected
  attributes: { device_class: 'smoke', friendly_name: smokeEntity.name },
} as unknown as HassState;

const coEntity = {
  device_id: null,
  entity_id: 'binary_sensor.co_alarm',
  id: 'co-entity-id',
  name: 'CO Alarm',
} as unknown as HassEntity;
const coStateMulti = {
  entity_id: coEntity.entity_id,
  state: 'off', // 'on' = CO detected
  attributes: { device_class: 'carbon_monoxide', friendly_name: coEntity.name },
} as unknown as HassState;

// sensor
const batteryLevelEntity = {
  device_id: null,
  entity_id: 'sensor.battery_level',
  id: 'battery-level-entity-id',
  name: 'Battery Level Sensor',
} as unknown as HassEntity;
const batteryLevelState = {
  entity_id: batteryLevelEntity.entity_id,
  state: '85',
  attributes: { state_class: 'measurement', device_class: 'battery', unit_of_measurement: '%', friendly_name: batteryLevelEntity.name },
} as unknown as HassState;

const batteryVoltageEntity = {
  device_id: null,
  entity_id: 'sensor.battery_voltage',
  id: 'battery-voltage-entity-id',
  name: 'Battery Voltage Sensor',
} as unknown as HassEntity;
const batteryVoltageState = {
  entity_id: batteryVoltageEntity.entity_id,
  state: '3.7',
  attributes: { state_class: 'measurement', device_class: 'voltage', unit_of_measurement: 'V', friendly_name: batteryVoltageEntity.name },
} as unknown as HassState;

const temperatureEntity = {
  device_id: null,
  entity_id: 'sensor.temperature',
  id: 'temperature-entity-id',
  name: 'Temperature Sensor',
} as unknown as HassEntity;
const temperatureState = {
  entity_id: temperatureEntity.entity_id,
  state: '22.6',
  attributes: { state_class: 'measurement', device_class: 'temperature', unit_of_measurement: '°C', friendly_name: temperatureEntity.name },
} as unknown as HassState;

const humidityEntity = {
  device_id: null,
  entity_id: 'sensor.humidity',
  id: 'humidity-entity-id',
  name: 'Humidity Sensor',
} as unknown as HassEntity;
const humidityState = {
  entity_id: humidityEntity.entity_id,
  state: '56.3',
  attributes: { state_class: 'measurement', device_class: 'humidity', unit_of_measurement: '%', friendly_name: humidityEntity.name },
} as unknown as HassState;

const pressureEntity = {
  device_id: null,
  entity_id: 'sensor.pressure',
  id: 'pressure-entity-id',
  name: 'Pressure Sensor',
} as unknown as HassEntity;
const pressureState = {
  entity_id: pressureEntity.entity_id,
  state: '1013',
  attributes: { state_class: 'measurement', device_class: 'pressure', unit_of_measurement: 'hPa', friendly_name: pressureEntity.name },
} as unknown as HassState;

const atmosphericPressureEntity = {
  device_id: null,
  entity_id: 'sensor.atmospheric_pressure',
  id: 'atmospheric-pressure-entity-id',
  name: 'Atmospheric Pressure Sensor',
} as unknown as HassEntity;
const atmosphericPressureState = {
  entity_id: atmosphericPressureEntity.entity_id,
  state: '1013',
  attributes: { state_class: 'measurement', device_class: 'atmospheric_pressure', unit_of_measurement: 'hPa', friendly_name: atmosphericPressureEntity.name },
} as unknown as HassState;

const illuminanceEntity = {
  device_id: null,
  entity_id: 'sensor.illuminance',
  id: 'illuminance-entity-id',
  name: 'Illuminance Sensor',
} as unknown as HassEntity;
const illuminanceState = {
  entity_id: illuminanceEntity.entity_id,
  state: '500',
  attributes: { state_class: 'measurement', device_class: 'illuminance', unit_of_measurement: 'lx', friendly_name: illuminanceEntity.name },
} as unknown as HassState;

const energyEntity = {
  device_id: null,
  entity_id: 'sensor.energy',
  id: 'energy-entity-id',
  name: 'Energy Sensor',
} as unknown as HassEntity;
const energyState = {
  entity_id: energyEntity.entity_id,
  state: '12.34',
  attributes: { state_class: 'total_increasing', device_class: 'energy', unit_of_measurement: 'kWh', friendly_name: energyEntity.name },
} as unknown as HassState;

const powerEntity = {
  device_id: null,
  entity_id: 'sensor.power',
  id: 'power-entity-id',
  name: 'Power Sensor',
} as unknown as HassEntity;
const powerState = {
  entity_id: powerEntity.entity_id,
  state: '100',
  attributes: { state_class: 'measurement', device_class: 'power', unit_of_measurement: 'W', friendly_name: powerEntity.name },
} as unknown as HassState;

const currentEntity = {
  device_id: null,
  entity_id: 'sensor.current',
  id: 'current-entity-id',
  name: 'Current Sensor',
} as unknown as HassEntity;
const currentState = {
  entity_id: currentEntity.entity_id,
  state: '0.5',
  attributes: { state_class: 'measurement', device_class: 'current', unit_of_measurement: 'A', friendly_name: currentEntity.name },
} as unknown as HassState;

const voltageEntity = {
  device_id: null,
  entity_id: 'sensor.voltage',
  id: 'voltage-entity-id',
  name: 'Voltage Sensor',
} as unknown as HassEntity;
const voltageState = {
  entity_id: voltageEntity.entity_id,
  state: '230',
  attributes: { state_class: 'measurement', device_class: 'voltage', unit_of_measurement: 'V', friendly_name: voltageEntity.name },
} as unknown as HassState;

const aqiEntity = {
  device_id: null,
  entity_id: 'sensor.air_quality',
  id: 'aqi-entity-id',
  name: 'Air Quality Sensor',
} as unknown as HassEntity;
const aqiState = {
  entity_id: aqiEntity.entity_id,
  state: 'fair',
  attributes: { state_class: 'measurement', device_class: 'aqi', friendly_name: aqiEntity.name },
} as unknown as HassState;

const vocEntity = {
  device_id: null,
  entity_id: 'sensor.volatile_organic_compounds',
  id: 'voc-entity-id',
  name: 'VOC Sensor',
} as unknown as HassEntity;
const vocState = {
  entity_id: vocEntity.entity_id,
  state: '100',
  attributes: { state_class: 'measurement', device_class: 'volatile_organic_compounds', friendly_name: vocEntity.name },
} as unknown as HassState;

const vocPartsEntity = {
  device_id: null,
  entity_id: 'sensor.volatile_organic_compounds_parts',
  id: 'voc-parts-entity-id',
  name: 'VOC Parts Sensor',
} as unknown as HassEntity;
const vocPartsState = {
  entity_id: vocPartsEntity.entity_id,
  state: '150',
  attributes: { state_class: 'measurement', device_class: 'volatile_organic_compounds_parts', friendly_name: vocPartsEntity.name },
} as unknown as HassState;

const co2Entity = {
  device_id: null,
  entity_id: 'sensor.carbon_dioxide',
  id: 'co2-sensor-entity-id',
  name: 'CO2 Sensor',
} as unknown as HassEntity;
const co2State = {
  entity_id: co2Entity.entity_id,
  state: '600',
  attributes: { state_class: 'measurement', device_class: 'carbon_dioxide', friendly_name: co2Entity.name },
} as unknown as HassState;

const coSensorEntity = {
  device_id: null,
  entity_id: 'sensor.carbon_monoxide',
  id: 'co-sensor-entity-id',
  name: 'CO Sensor',
} as unknown as HassEntity;
const coSensorState = {
  entity_id: coSensorEntity.entity_id,
  state: '30',
  attributes: { state_class: 'measurement', device_class: 'carbon_monoxide', friendly_name: coSensorEntity.name },
} as unknown as HassState;

const no2Entity = {
  device_id: null,
  entity_id: 'sensor.nitrogen_dioxide',
  id: 'no2-entity-id',
  name: 'NO2 Sensor',
} as unknown as HassEntity;
const no2State = {
  entity_id: no2Entity.entity_id,
  state: '15',
  attributes: { state_class: 'measurement', device_class: 'nitrogen_dioxide', friendly_name: no2Entity.name },
} as unknown as HassState;

const ozoneEntity = {
  device_id: null,
  entity_id: 'sensor.ozone',
  id: 'ozone-entity-id',
  name: 'Ozone Sensor',
} as unknown as HassEntity;
const ozoneState = {
  entity_id: ozoneEntity.entity_id,
  state: '5',
  attributes: { state_class: 'measurement', device_class: 'ozone', friendly_name: ozoneEntity.name },
} as unknown as HassState;

const formaldehydeEntity = {
  device_id: null,
  entity_id: 'sensor.formaldehyde',
  id: 'formaldehyde-entity-id',
  name: 'Formaldehyde Sensor',
} as unknown as HassEntity;
const formaldehydeState = {
  entity_id: formaldehydeEntity.entity_id,
  state: '2',
  attributes: { state_class: 'measurement', device_class: 'formaldehyde', friendly_name: formaldehydeEntity.name },
} as unknown as HassState;

const radonEntity = {
  device_id: null,
  entity_id: 'sensor.radon',
  id: 'radon-entity-id',
  name: 'Radon Sensor',
} as unknown as HassEntity;
const radonState = {
  entity_id: radonEntity.entity_id,
  state: '50',
  attributes: { state_class: 'measurement', device_class: 'radon', friendly_name: radonEntity.name },
} as unknown as HassState;

const pm1Entity = {
  device_id: null,
  entity_id: 'sensor.pm1',
  id: 'pm1-entity-id',
  name: 'PM1 Sensor',
} as unknown as HassEntity;
const pm1State = {
  entity_id: pm1Entity.entity_id,
  state: '5',
  attributes: { state_class: 'measurement', device_class: 'pm1', friendly_name: pm1Entity.name },
} as unknown as HassState;

const pm25Entity = {
  device_id: null,
  entity_id: 'sensor.pm25',
  id: 'pm25-entity-id',
  name: 'PM2.5 Sensor',
} as unknown as HassEntity;
const pm25State = {
  entity_id: pm25Entity.entity_id,
  state: '12',
  attributes: { state_class: 'measurement', device_class: 'pm25', friendly_name: pm25Entity.name },
} as unknown as HassState;

const pm10Entity = {
  device_id: null,
  entity_id: 'sensor.pm10',
  id: 'pm10-entity-id',
  name: 'PM10 Sensor',
} as unknown as HassEntity;
const pm10State = {
  entity_id: pm10Entity.entity_id,
  state: '20',
  attributes: { state_class: 'measurement', device_class: 'pm10', friendly_name: pm10Entity.name },
} as unknown as HassState;

// control
const switchEntity = {
  device_id: null,
  entity_id: 'switch.switch',
  id: '0b25a337cb83edefb1d310450ad2b0ac',
  name: 'Single Entity Switch',
} as unknown as HassEntity;
const switchState = {
  entity_id: switchEntity.entity_id,
  state: 'on',
  attributes: { friendly_name: switchEntity.name },
} as unknown as HassState;

const lightOnOffEntity = {
  device_id: null,
  entity_id: 'light.light_onoff',
  id: 'light-entity-id',
  name: 'Single Entity Light OnOff',
} as unknown as HassEntity;
const lightOnOffState = {
  entity_id: lightOnOffEntity.entity_id,
  state: 'on',
  attributes: { friendly_name: lightOnOffEntity.name },
} as unknown as HassState;

const lightDimmerEntity = {
  device_id: null,
  entity_id: 'light.light_dimmer',
  id: 'light-entity-id',
  name: 'Single Entity Light Dimmer',
} as unknown as HassEntity;
const lightDimmerState = {
  entity_id: lightDimmerEntity.entity_id,
  state: 'on',
  attributes: { friendly_name: lightDimmerEntity.name, brightness: 150 },
} as unknown as HassState;

const lightCtEntity = {
  device_id: null,
  entity_id: 'light.light_ct',
  id: 'light-entity-id',
  name: 'Single Entity Light CT',
} as unknown as HassEntity;
const lightCtState = {
  entity_id: lightCtEntity.entity_id,
  state: 'on',
  attributes: { friendly_name: lightCtEntity.name, brightness: 100, color_temp_kelvin: 2000, supported_color_modes: ['color_temp'], color_mode: 'color_temp' },
} as unknown as HassState;

// lock
const lockEntity = {
  device_id: null,
  entity_id: 'lock.lock',
  id: 'lock-entity-id',
  name: 'Single Entity Lock',
} as unknown as HassEntity;
const lockState = {
  entity_id: lockEntity.entity_id,
  state: 'locked',
  attributes: { friendly_name: lockEntity.name },
} as unknown as HassState;

// valve
const valveEntity = {
  device_id: null,
  entity_id: 'valve.valve',
  id: 'valve-entity-id',
  name: 'Single Entity Valve',
} as unknown as HassEntity;
const valveState = {
  entity_id: valveEntity.entity_id,
  state: 'open',
  attributes: { friendly_name: valveEntity.name, current_position: 50 },
} as unknown as HassState;

// vacuum
const vacuumEntity = {
  device_id: null,
  entity_id: 'vacuum.vacuum',
  id: 'vacuum-entity-id',
  name: 'Single Entity Vacuum',
} as unknown as HassEntity;
const vacuumState = {
  entity_id: vacuumEntity.entity_id,
  state: 'docked',
  attributes: { friendly_name: vacuumEntity.name },
} as unknown as HassState;

// fan
const fanEntity = {
  device_id: null,
  entity_id: 'fan.fan',
  id: 'fan-entity-id',
  name: 'Single Entity Fan',
} as unknown as HassEntity;
const fanState = {
  entity_id: fanEntity.entity_id,
  state: 'on',
  attributes: { friendly_name: fanEntity.name, percentage: 50, preset_modes: ['auto', 'low', 'medium', 'high'], preset_mode: 'auto' },
} as unknown as HassState;

const fanCompleteEntity = {
  device_id: null,
  entity_id: 'fan.fan_complete',
  id: 'fan-complete-entity-id',
  name: 'Single Entity Fan Complete',
} as unknown as HassEntity;
const fanCompleteState = {
  entity_id: fanCompleteEntity.entity_id,
  state: 'on',
  attributes: {
    friendly_name: fanCompleteEntity.name,
    percentage: 50,
    preset_modes: ['auto', 'low', 'medium', 'high'],
    preset_mode: 'auto',
    direction: 'forward',
    oscillate: true,
  },
} as unknown as HassState;

// climate
const climateEntity = {
  device_id: null,
  entity_id: 'climate.climate_heat_cool',
  id: 'climate-heat_cool-entity-id',
  name: 'Single Entity Climate Heat Cool',
} as unknown as HassEntity;
const climateState = {
  entity_id: climateEntity.entity_id,
  state: 'heat_cool',
  attributes: {
    friendly_name: climateEntity.name,
    hvac_modes: ['off', 'heat', 'cool', 'heat_cool'],
    target_temp_low: 20,
    target_temp_high: 24,
    current_temperature: 22,
    min_temp: 5,
    max_temp: 35,
  },
} as unknown as HassState;

const climateHeatEntity = {
  device_id: null,
  entity_id: 'climate.climate_heat',
  id: 'climate-heat-entity-id',
  name: 'Single Entity Climate Heat',
} as unknown as HassEntity;
const climateHeatState = {
  entity_id: climateHeatEntity.entity_id,
  state: 'heat',
  attributes: {
    friendly_name: climateHeatEntity.name,
    hvac_modes: ['off', 'heat'],
    temperature: 20,
    current_temperature: 22,
    min_temp: 5,
    max_temp: 35,
  },
} as unknown as HassState;

const climateCoolEntity = {
  device_id: null,
  entity_id: 'climate.climate_cool',
  id: 'climate-cool-entity-id',
  name: 'Single Entity Climate Cool',
} as unknown as HassEntity;
const climateCoolState = {
  entity_id: climateCoolEntity.entity_id,
  state: 'cool',
  attributes: {
    friendly_name: climateCoolEntity.name,
    hvac_modes: ['off', 'cool'],
    temperature: 20,
    current_temperature: 18,
    min_temp: 5,
    max_temp: 35,
  },
} as unknown as HassState;

// Heating only with a schedule (issue #247)
const climateHeatAutoEntity = {
  device_id: null,
  entity_id: 'climate.climate_heat_auto',
  id: 'climate-heat-auto-entity-id',
  name: 'Single Entity Climate Heat Auto',
} as unknown as HassEntity;
const climateHeatAutoState = {
  entity_id: climateHeatAutoEntity.entity_id,
  state: 'off',
  attributes: {
    friendly_name: climateHeatAutoEntity.name,
    hvac_modes: ['off', 'auto', 'heat'],
    temperature: 21,
    current_temperature: 19,
    min_temp: 5,
    max_temp: 35,
  },
} as unknown as HassState;

// Heating and cooling without heat_cool
const climateHeatAndCoolEntity = {
  device_id: null,
  entity_id: 'climate.climate_heat_and_cool',
  id: 'climate-heat-and-cool-entity-id',
  name: 'Single Entity Climate Heat And Cool',
} as unknown as HassEntity;
const climateHeatAndCoolState = {
  entity_id: climateHeatAndCoolEntity.entity_id,
  state: 'off',
  attributes: {
    friendly_name: climateHeatAndCoolEntity.name,
    hvac_modes: ['off', 'auto', 'heat', 'cool'],
    temperature: 21,
    current_temperature: 19,
    min_temp: 5,
    max_temp: 35,
  },
} as unknown as HassState;

const buttonEntity = {
  device_id: null,
  entity_id: 'event.shelly_button',
  id: 'event.shelly_button-entity-id',
  name: 'Button',
} as unknown as HassEntity;
const buttonState = {
  entity_id: buttonEntity.entity_id,
  state: 'unknown',
  attributes: {
    event_types: ['single', 'double', 'long'],
    event_type: 'single',
    device_class: 'button',
    friendly_name: 'Shelly button',
  },
} as unknown as HassState;
