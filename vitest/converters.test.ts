/**
 * @file vitest/converters.test.ts
 * @description This file contains the tests for the HomeAssistantPlatform converters.
 * @author Luca Liguori
 */

/* oxlint-disable vitest/no-conditional-expect */

import { airQualitySensor, electricalSensor, powerSource, pressureSensor } from 'matterbridge';
import { AirQuality, ColorControl, FanControl, LevelControl, OnOff, PowerSource, SmokeCoAlarm, Thermostat } from 'matterbridge/matter/clusters';

import {
  clamp,
  convertHAClimateAutoToMatter,
  convertHAFanPresetModeToMatter,
  convertHAFanPresetModesToMatter,
  convertHAXYToMatter,
  convertMatterXYToHA,
  executesIfOff,
  getCoverCapabilities,
  getFeatureNames,
  hassCommandConverter,
  hassDomainBinarySensorsConverter,
  hassDomainConverter,
  hassDomainSensorsConverter,
  hassSubscribeConverter,
  hassUpdateAttributeConverter,
  hassUpdateStateConverter,
  kelvinToMireds,
  miredsToKelvin,
  roundTo,
  temp,
  tempToFahrenheit,
} from '../src/converters.js';
import {
  ClimateEntityFeature,
  ColorMode,
  FanEntityFeature,
  type HassConfig,
  type HassState,
  type HassUnitSystem,
  HVACMode,
  UnitOfTemperature,
  VacuumEntityFeature,
} from '../src/haTypes.js';
import { HomeAssistant } from '../src/homeAssistant.js';

function createSelectState(options: string[]): HassState {
  return {
    entity_id: 'select.test_mode',
    state: options[0] ?? '',
    last_changed: '',
    last_reported: '',
    last_updated: '',
    attributes: { options } as HassState['attributes'],
    context: { id: '', parent_id: null, user_id: null },
  };
}

describe('HassPlatform converters', () => {
  it('should detect the cover lift and tilt capabilities', () => {
    expect(getCoverCapabilities({} as HassState['attributes'])).toEqual({ lift: true, tilt: false });
    expect(getCoverCapabilities({ supported_features: 3 } as HassState['attributes'])).toEqual({ lift: true, tilt: false });
    expect(getCoverCapabilities({ supported_features: 15, current_position: 50 } as HassState['attributes'])).toEqual({ lift: true, tilt: false });
    expect(getCoverCapabilities({ supported_features: 240 } as HassState['attributes'])).toEqual({ lift: false, tilt: true });
    expect(getCoverCapabilities({ supported_features: 207 } as HassState['attributes'])).toEqual({ lift: true, tilt: true });
    expect(getCoverCapabilities({ supported_features: 255 } as HassState['attributes'])).toEqual({ lift: true, tilt: true });
    expect(getCoverCapabilities({ current_tilt_position: 50 } as HassState['attributes'])).toEqual({ lift: false, tilt: true });
    expect(getCoverCapabilities({ current_position: 10, current_tilt_position: 50 } as HassState['attributes'])).toEqual({ lift: true, tilt: true });
  });

  it('should return the feature names for supported features', () => {
    expect(getFeatureNames(FanEntityFeature, 0)).toEqual([]);
    // oxlint-disable-next-line unicorn/no-useless-undefined
    expect(getFeatureNames(FanEntityFeature, undefined)).toEqual([]);
    expect(getFeatureNames(FanEntityFeature, 63)).toEqual(['SET_SPEED', 'OSCILLATE', 'DIRECTION', 'PRESET_MODE', 'TURN_OFF', 'TURN_ON']);
    // hvac_modes: [ 'auto', 'heat', 'off' ]
    expect(getFeatureNames(ClimateEntityFeature, 401)).toEqual(['TARGET_TEMPERATURE', 'PRESET_MODE', 'TURN_OFF', 'TURN_ON']);
    // hvac_modes: [ 'off', 'heat' ]
    expect(getFeatureNames(ClimateEntityFeature, 409)).toEqual(['TARGET_TEMPERATURE', 'FAN_MODE', 'PRESET_MODE', 'TURN_OFF', 'TURN_ON']);
    // hvac_modes: [ 'off', 'heat', 'cool' ]
    expect(getFeatureNames(ClimateEntityFeature, 409)).toEqual(['TARGET_TEMPERATURE', 'FAN_MODE', 'PRESET_MODE', 'TURN_OFF', 'TURN_ON']);
    // Demo Ecobee: hvac_modes: [ "off", "cool", "heat_cool", "auto", "dry", "fan_only" ]
    expect(getFeatureNames(ClimateEntityFeature, 442)).toEqual(['TARGET_TEMPERATURE_RANGE', 'FAN_MODE', 'PRESET_MODE', 'SWING_MODE', 'TURN_OFF', 'TURN_ON']);
    // Demo Hvac: hvac_modes: [ "off", "heat", "cool", "auto", "dry", "fan_only" ]
    expect(getFeatureNames(ClimateEntityFeature, 943)).toEqual([
      'TARGET_TEMPERATURE',
      'TARGET_TEMPERATURE_RANGE',
      'TARGET_HUMIDITY',
      'FAN_MODE',
      'SWING_MODE',
      'TURN_OFF',
      'TURN_ON',
      'SWING_HORIZONTAL_MODE',
    ]);
  });

  it('should clamp values between a minimum and maximum', () => {
    expect(clamp(32, 30, 40)).toBe(32);
    expect(clamp(25, 30, 40)).toBe(30);
    expect(clamp(45, 30, 40)).toBe(40);
  });

  it('should convert Fahrenheit to Celsius', () => {
    expect(temp(32)).toBe(32);
    expect(temp(212, '°F')).toBe(100);
    expect(temp(-40)).toBe(-40);
    expect(temp(-148, '°F')).toBe(-100);
  });

  it('should convert Celsius to Fahrenheit', () => {
    HomeAssistant.hassConfig = {
      unit_system: {
        temperature: UnitOfTemperature.FAHRENHEIT,
      } as HassUnitSystem,
    } as HassConfig;
    expect(tempToFahrenheit(32)).toBe(89.6);
    expect(tempToFahrenheit(100)).toBe(212);
    expect(tempToFahrenheit(-40)).toBe(-40);
    expect(tempToFahrenheit(-100)).toBe(-148);
    HomeAssistant.hassConfig = {
      unit_system: {
        temperature: UnitOfTemperature.CELSIUS,
      } as HassUnitSystem,
    } as HassConfig;
    expect(tempToFahrenheit(32.1)).toBe(32.1);
    expect(tempToFahrenheit(100.8)).toBe(100.8);
    expect(tempToFahrenheit(-40.6)).toBe(roundTo(-40.6, 2));
    expect(tempToFahrenheit(-99.99)).toBe(roundTo(-99.99, 2));
  });

  it('should convert mireds and kelvin', () => {
    // Mireds to Kelvin
    expect(miredsToKelvin(500, 'floor')).toBe(2000);
    expect(miredsToKelvin(333, 'floor')).toBe(3003);
    expect(miredsToKelvin(250, 'floor')).toBe(4000);
    expect(miredsToKelvin(200, 'floor')).toBe(5000);
    expect(miredsToKelvin(200, 'ceil')).toBe(5000);
    expect(miredsToKelvin(200)).toBe(5000);
    expect(miredsToKelvin(200, 'floor')).toBe(5000);
    expect(miredsToKelvin(153, 'floor')).toBe(6535);
    expect(miredsToKelvin(147, 'floor')).toBe(6802);

    // Kelvin to Mireds
    expect(kelvinToMireds(2000, 'floor')).toBe(500);
    expect(kelvinToMireds(2500, 'floor')).toBe(400);
    expect(kelvinToMireds(3000, 'floor')).toBe(333);
    expect(kelvinToMireds(4000, 'floor')).toBe(250);
    expect(kelvinToMireds(5000, 'floor')).toBe(200);
    expect(kelvinToMireds(5000, 'ceil')).toBe(200);
    expect(kelvinToMireds(5000)).toBe(200);
    expect(kelvinToMireds(6500, 'floor')).toBe(153);
    expect(kelvinToMireds(6800, 'floor')).toBe(147);
  });

  it('should verify the hassUpdateStateConverter converter', () => {
    hassUpdateStateConverter.forEach((converter) => {
      expect(converter.domain.length).toBeGreaterThan(0);
      if (converter.domain === 'climate' && converter.state === 'auto') {
        expect(converter.clusterId).toBeUndefined();
      }
    });
  });

  it('should verify the hassUpdateAttributeConverter converter', () => {
    hassUpdateAttributeConverter.forEach((converter) => {
      expect(converter.domain.length).toBeGreaterThan(0);
      if (converter.domain === 'light' && converter.with === 'brightness') {
        expect(converter.converter(0, {} as HassState)).toBe(null);
        expect(converter.converter(1, {} as HassState)).toBe(1);
        expect(converter.converter(255, {} as HassState)).toBe(254);
      }
      if (converter.domain === 'light' && converter.with === 'color_mode') {
        converter.converter('', {} as HassState);
        converter.converter('unknown', {} as HassState);
        converter.converter('hs', {} as HassState);
        converter.converter('rgb', {} as HassState);
        converter.converter('xy', {} as HassState);
        converter.converter('color_temp', {} as HassState);
      }
      if (converter.domain === 'light' && converter.with === 'color_temp_kelvin') {
        converter.converter(2, {
          attributes: { color_mode: ColorMode.COLOR_TEMP },
        } as HassState);
        converter.converter(undefined, {} as HassState);
      }
      if (converter.domain === 'light' && converter.with === 'hs_color') {
        converter.converter([0, 0], {
          attributes: { color_mode: ColorMode.HS },
        } as HassState);
        converter.converter([0, 0], {
          attributes: { color_mode: ColorMode.RGB },
        } as HassState);
        converter.converter(undefined, {} as HassState);
      }
      if (converter.domain === 'light' && converter.with === 'xy_color') {
        converter.converter([0, 0], {
          attributes: { color_mode: ColorMode.XY },
        } as HassState);
        converter.converter(undefined, {} as HassState);
      }
      if (converter.domain === 'fan' && converter.with === 'percentage') {
        converter.converter(0, {} as HassState);
        converter.converter(50, {} as HassState);
      }
      if (converter.domain === 'fan' && converter.with === 'preset_mode' && converter.attribute === 'fanMode') {
        converter.converter('low', {} as HassState);
        converter.converter('medium', {} as HassState);
        converter.converter('high', {} as HassState);
        converter.converter('auto', {} as HassState);
        converter.converter('none', {} as HassState);
        converter.converter('on', {} as HassState);
      }
      if (converter.domain === 'fan' && converter.with === 'direction') {
        converter.converter('forward', {} as HassState);
        converter.converter('reverse', {} as HassState);
        converter.converter('short', {} as HassState);
      }
      if (converter.domain === 'fan' && converter.with === 'oscillating') {
        converter.converter(true, {} as HassState);
        converter.converter(false, {} as HassState);
        converter.converter('wrong', {} as HassState);
      }
      if (converter.domain === 'cover' && (converter.with === 'current_position' || converter.with === 'current_tilt_position')) {
        expect(converter.converter(0, {} as HassState)).toBe(10000);
        expect(converter.converter(100, {} as HassState)).toBe(0);
        expect(converter.converter(-1, {} as HassState)).toBe(null);
        expect(converter.converter(undefined, {} as HassState)).toBe(null);
      }
      if (converter.domain === 'climate' && converter.with === 'temperature') {
        expect(converter.converter(20, { state: HVACMode.AUTO, attributes: { hvac_modes: [HVACMode.HEAT, HVACMode.COOL] } } as HassState)).toBe(2000);
        expect(converter.converter(20, { state: HVACMode.AUTO, attributes: { hvac_modes: [HVACMode.HEAT, HVACMode.COOL] } } as HassState)).toBe(2000);
        if (converter.attribute === 'occupiedHeatingSetpoint')
          expect(converter.converter(20, { state: HVACMode.HEAT, attributes: { hvac_modes: [HVACMode.HEAT] } } as HassState)).toBe(2000);
        if (converter.attribute === 'occupiedHeatingSetpoint')
          expect(converter.converter(20, { state: HVACMode.COOL, attributes: { hvac_modes: [HVACMode.COOL] } } as HassState)).toBe(null);
        if (converter.attribute === 'occupiedCoolingSetpoint')
          expect(converter.converter(20, { state: HVACMode.COOL, attributes: { hvac_modes: [HVACMode.HEAT, HVACMode.COOL] } } as HassState)).toBe(2000);
        if (converter.attribute === 'occupiedCoolingSetpoint')
          expect(converter.converter(20, { state: HVACMode.HEAT, attributes: { hvac_modes: [HVACMode.HEAT] } } as HassState)).toBe(null);
        converter.converter(20, { state: '' } as HassState);
        expect(converter.converter('20', { state: '' } as HassState)).toBe(null);
      }
      if (converter.domain === 'climate' && converter.with === 'target_temp_high') {
        expect(converter.converter(20, { state: HVACMode.HEAT, attributes: { hvac_modes: [HVACMode.HEAT, HVACMode.COOL] } } as HassState)).toBe(2000);
        expect(converter.converter(20, { state: HVACMode.COOL, attributes: { hvac_modes: [HVACMode.HEAT, HVACMode.COOL] } } as HassState)).toBe(2000);
        expect(converter.converter(20, { state: HVACMode.HEAT_COOL, attributes: { hvac_modes: [HVACMode.HEAT_COOL, HVACMode.HEAT, HVACMode.COOL] } } as HassState)).toBe(2000);
        expect(converter.converter('20', { state: HVACMode.HEAT_COOL } as HassState)).toBe(null);
      }
      if (converter.domain === 'climate' && converter.with === 'target_temp_low') {
        expect(converter.converter(20, { state: HVACMode.HEAT, attributes: { hvac_modes: [HVACMode.HEAT, HVACMode.COOL] } } as HassState)).toBe(2000);
        expect(converter.converter(20, { state: HVACMode.COOL, attributes: { hvac_modes: [HVACMode.HEAT, HVACMode.COOL] } } as HassState)).toBe(2000);
        expect(converter.converter(20, { state: HVACMode.HEAT_COOL, attributes: { hvac_modes: [HVACMode.HEAT_COOL, HVACMode.HEAT, HVACMode.COOL] } } as HassState)).toBe(2000);
        expect(converter.converter('20', { state: HVACMode.HEAT_COOL } as HassState)).toBe(null);
      }
      if (converter.domain === 'climate' && converter.with === 'current_temperature') {
        expect(converter.converter(20, {} as HassState)).toBe(2000);
        expect(converter.converter('20', {} as HassState)).toBe(null);
      }
      if (converter.domain === 'valve' && converter.with === 'current_position') {
        expect(converter.converter(0, {} as HassState)).toBe(0);
        expect(converter.converter(100, {} as HassState)).toBe(100);
        expect(converter.converter(-1, {} as HassState)).toBe(null);
      }
    });
  });

  it('should verify the hassDomainConverter converter', () => {
    hassDomainConverter.forEach((converter) => {
      expect(converter.domain.length).toBeGreaterThan(0);
    });
  });

  it('should verify the hassDomainSensorsConverter converter', () => {
    hassDomainSensorsConverter.forEach((converter) => {
      expect(converter.domain.length).toBeGreaterThan(0);
      if (converter.withStateClass === 'measurement' && converter.withDeviceClass === 'temperature') {
        expect(converter.converter(32, '°F')).toBe(0);
        expect(converter.converter(212, '°F')).toBe(10000);
        expect(converter.converter(-40, '°C')).toBe(-4000);
      } else if (converter.withStateClass === 'measurement' && converter.deviceType === pressureSensor) {
        expect(converter.converter(900, 'hPa')).toBe(900);
        expect(converter.converter(90, 'kPa')).toBe(900);
        expect(converter.converter(29.4, 'inHg')).toBe(996);
        expect(converter.converter(14.5038, 'psi')).toBe(1000);
        expect(converter.converter(29.4)).toBe(null);
        expect(converter.converter(0, 'inHg')).toBe(null);
      } else if (converter.withStateClass === 'measurement' && converter.withDeviceClass === 'voltage' && converter.deviceType === powerSource) {
        expect(converter.converter(32, 'mV')).toBe(32);
        expect(converter.converter(1.5, 'V')).toBe(1500);
        expect(converter.converter(-40, 'V')).toBe(null);
      } else if (converter.withStateClass === 'measurement' && converter.withDeviceClass === 'voltage' && converter.deviceType === electricalSensor) {
        expect(converter.converter(32, 'V')).toBe(32000);
        expect(converter.converter(212, 'mV')).toBe(null);
      } else if (converter.withStateClass === 'total_increasing' && converter.withDeviceClass === 'energy' && converter.deviceType === electricalSensor) {
        expect(converter.converter(32, 'kWh')).toEqual({ energy: 32000000 });
        expect(converter.converter(212, 'Wh')).toBe(null);
      } else if (converter.withStateClass === 'measurement' && converter.withDeviceClass === 'power' && converter.deviceType === electricalSensor) {
        expect(converter.converter(32, 'W')).toBe(32000);
        expect(converter.converter(212, 'Wh')).toBe(null);
      } else if (converter.withStateClass === 'measurement' && converter.withDeviceClass === 'current' && converter.deviceType === electricalSensor) {
        expect(converter.converter(32, 'A')).toBe(32000);
        expect(converter.converter(212, 'Ah')).toBe(null);
      } else if (converter.withStateClass === 'measurement' && converter.withDeviceClass === 'aqi' && converter.deviceType === airQualitySensor) {
        // Test numeric AQI values
        expect(converter.converter(0, 'AQI')).toBe(AirQuality.AirQualityEnum.Good); // 1 -> 1
        expect(converter.converter(1, 'AQI')).toBe(AirQuality.AirQualityEnum.Good); // 1 -> 1
        expect(converter.converter(100, 'AQI')).toBe(AirQuality.AirQualityEnum.Fair); // 100 -> 2
        expect(converter.converter(200, 'AQI')).toBe(AirQuality.AirQualityEnum.Moderate); // 200 -> 3
        expect(converter.converter(300, 'AQI')).toBe(AirQuality.AirQualityEnum.Poor); // 300 -> 4
        expect(converter.converter(400, 'AQI')).toBe(AirQuality.AirQualityEnum.VeryPoor); // 400 -> 5
        expect(converter.converter(500, 'AQI')).toBe(AirQuality.AirQualityEnum.ExtremelyPoor); // 500 -> 6
        expect(converter.converter(-1, 'AQI')).toBe(null);
        expect(converter.converter(501, 'AQI')).toBe(null);
        expect(converter.converter(10, 'other')).toBe(AirQuality.AirQualityEnum.Good);

        // Test enum/text AQI values
        expect(converter.converter('excellent')).toBe(AirQuality.AirQualityEnum.Good);
        expect(converter.converter('healthy')).toBe(AirQuality.AirQualityEnum.Good);
        expect(converter.converter('fine')).toBe(AirQuality.AirQualityEnum.Good);
        expect(converter.converter('good')).toBe(AirQuality.AirQualityEnum.Good);
        expect(converter.converter('fair')).toBe(AirQuality.AirQualityEnum.Fair);
        expect(converter.converter('moderate')).toBe(AirQuality.AirQualityEnum.Moderate);
        expect(converter.converter('poor')).toBe(AirQuality.AirQualityEnum.Poor);
        expect(converter.converter('unhealthy_for_sensitive_groups')).toBe(AirQuality.AirQualityEnum.Poor);
        expect(converter.converter('unhealthy')).toBe(AirQuality.AirQualityEnum.VeryPoor);
        expect(converter.converter('very_poor')).toBe(AirQuality.AirQualityEnum.VeryPoor);
        expect(converter.converter('very_unhealthy')).toBe(AirQuality.AirQualityEnum.ExtremelyPoor);
        expect(converter.converter('hazardous')).toBe(AirQuality.AirQualityEnum.ExtremelyPoor);
        expect(converter.converter('extremely_poor')).toBe(AirQuality.AirQualityEnum.ExtremelyPoor);
        expect(converter.converter('GOOD')).toBe(AirQuality.AirQualityEnum.Good); // Test case insensitive
        expect(converter.converter('unknown')).toBe(null);
        expect(converter.converter('invalid')).toBe(null);
      } else if (converter.withStateClass === 'measurement') {
        // console.warn(`Converter for ${converter.domain} with state class ${converter.withStateClass} and device class ${converter.withDeviceClass}`);
        expect(converter.converter(0)).not.toBe(null);
        expect(converter.converter(undefined as unknown as number)).toBe(null);
      }
    });
  });

  it('should verify the hassDomainBinarySensorsConverter converter', () => {
    hassDomainBinarySensorsConverter.forEach((converter) => {
      expect(converter.domain.length).toBeGreaterThan(0);
      if (converter.domain === 'binary_sensor') {
        expect(converter.converter('on')).not.toBe(null);
        expect(converter.converter('off')).not.toBe(null);
      }
      if (converter.withDeviceClass === 'battery_charging') {
        expect(converter.converter('on')).toBe(PowerSource.BatChargeState.IsCharging);
        expect(converter.converter('off')).toBe(PowerSource.BatChargeState.IsNotCharging);
        expect(converter.converter('unavailable')).toBe(PowerSource.BatChargeState.Unknown);
      }
      if (converter.withDeviceClass === 'smoke' || converter.withDeviceClass === 'carbon_monoxide') {
        expect(converter.converter('on')).toBe(SmokeCoAlarm.AlarmState.Critical);
        expect(converter.converter('off')).toBe(SmokeCoAlarm.AlarmState.Normal);
        expect(converter.converter('unknown')).toBeNull();
      }
    });
  });

  it('should verify the hassCommandConverter converter', () => {
    hassCommandConverter.forEach((converter) => {
      expect(converter.domain.length).toBeGreaterThan(0);
      if (converter.converter && converter.domain === 'cover' && converter.service === 'set_cover_position') {
        expect(converter.converter({ liftPercent100thsValue: 10000 }, undefined, {})).toEqual({ position: 0 });
      }
      if (converter.converter && converter.domain === 'cover' && converter.service === 'set_cover_position') {
        expect(converter.converter({ liftPercent100thsValue: 3000 }, undefined, {})).toEqual({ position: 70 });
      }
      if (converter.converter && converter.domain === 'cover' && converter.service === 'set_cover_position') {
        expect(converter.converter({ liftPercent100thsValue: 0 }, undefined, {})).toEqual({ position: 100 });
      }
      if (converter.converter && converter.domain === 'cover' && converter.service === 'set_cover_tilt_position') {
        expect(converter.converter({ tiltPercent100thsValue: 10000 }, undefined, {})).toEqual({ tilt_position: 0 });
        expect(converter.converter({ tiltPercent100thsValue: 3000 }, undefined, {})).toEqual({ tilt_position: 70 });
        expect(converter.converter({ tiltPercent100thsValue: 0 }, undefined, {})).toEqual({ tilt_position: 100 });
      }
      if (converter.converter && converter.domain === 'valve' && converter.service === 'set_valve_position') {
        expect(converter.converter({ targetLevel: 100 }, undefined, {})).toEqual({ position: 100 });
      }
      if (converter.converter && converter.domain === 'valve' && converter.service === 'set_valve_position') {
        expect(converter.converter({ targetLevel: 0 }, undefined, {})).toEqual({ position: 0 });
      }
      if (converter.converter && converter.command === 'moveToLevel') {
        expect(converter.converter({ level: 254 }, undefined, undefined as any, undefined as any)).toEqual({ brightness: 255 });
      }
      if (converter.converter && converter.command === 'moveToLevelWithOnOff') {
        expect(converter.converter({ level: 56 }, undefined, undefined as any, undefined as any)).toEqual({ brightness: 56 });
      }
      if (converter.converter && (converter.command === 'LevelControl.step' || converter.command === 'LevelControl.stepWithOnOff')) {
        expect(converter.converter({ stepMode: 0, stepSize: 254 }, undefined, undefined as any, undefined as any)).toEqual({ brightness_step: 255 });
        expect(converter.converter({ stepMode: 1, stepSize: 127 }, undefined, undefined as any, undefined as any)).toEqual({ brightness_step: -128 });
        expect(converter.converter({ stepMode: 0, stepSize: 0 }, undefined, undefined as any, undefined as any)).toEqual({ brightness_step: 0 });
      }
      if (converter.converter && converter.command === 'LevelControl.step') {
        const endpointWithLevel = { getAttribute: (_c: unknown, attr: string) => (attr === 'minLevel' ? 1 : 200) } as any;
        const endpointAtLowLevel = { getAttribute: (_c: unknown, attr: string) => (attr === 'minLevel' ? 1 : 10) } as any;
        const endpointWithNulls = { getAttribute: () => null } as any;
        expect(converter.converter({ stepMode: LevelControl.StepMode.Down, stepSize: 50 }, endpointWithLevel, undefined as any)).toEqual({ brightness_step: -50 });
        expect(converter.converter({ stepMode: LevelControl.StepMode.Down, stepSize: 20 }, endpointAtLowLevel, undefined as any)).toEqual({ brightness: 1 });
        expect(converter.converter({ stepMode: LevelControl.StepMode.Down, stepSize: 20 }, endpointWithNulls, undefined as any)).toEqual({ brightness: 1 });
      }
      if (converter.converter && converter.command === 'moveToColorTemperature') {
        expect(converter.converter({ colorTemperatureMireds: 200 }, undefined, undefined as any, { attributes: {} } as HassState)).toEqual({ color_temp_kelvin: 5000 });
      }
      if (converter.converter && converter.command === 'moveToColorTemperature') {
        expect(
          converter.converter(
            { colorTemperatureMireds: 200 },
            undefined,
            undefined as any,
            { attributes: { min_color_temp_kelvin: 1, max_color_temp_kelvin: 10000 } } as HassState,
          ),
        ).toEqual({ color_temp_kelvin: 5000 });
      }
      if (converter.converter && converter.command === 'moveToColor') {
        expect(converter.converter({ colorX: 32000, colorY: 32000 }, undefined, undefined as any, undefined as any)).toEqual({ xy_color: [0.4883, 0.4883] });
      }
      if (converter.converter && converter.command === 'moveToHue') {
        expect(converter.converter({ hue: 100 }, undefined, { currentSaturation: { value: 50 } }, undefined as any)).toEqual({ hs_color: [142, 20] });
      }
      if (converter.converter && converter.command === 'moveToSaturation') {
        expect(converter.converter({ saturation: 50 }, undefined, { currentHue: { value: 100 } }, undefined as any)).toEqual({ hs_color: [142, 20] });
      }
      if (converter.converter && converter.command === 'moveToHueAndSaturation') {
        expect(
          converter.converter(
            {
              hue: 100,
              saturation: 50,
            },
            undefined,
            undefined as any,
            undefined as any,
          ),
        ).toEqual({ hs_color: [142, 20] });
      }
      if (converter.converter && converter.command === 'changeToMode' && converter.service === 'select_option') {
        expect(converter.converter({ newMode: 2 }, undefined, undefined as any, createSelectState(['Eco', 'Comfort']))).toEqual({ option: 'Comfort' });
        expect(converter.converter({}, undefined, undefined as any, createSelectState(['Eco', 'Comfort']))).toBeUndefined();
        expect(converter.converter({ newMode: 3 }, undefined, undefined as any, createSelectState(['Eco', 'Comfort']))).toBeUndefined();
        expect(converter.converter({ newMode: 1 }, undefined, undefined as any, createSelectState([]))).toBeUndefined();
      }
      if (converter.command === 'changeToMode' && converter.domain === 'vacuum') {
        if (typeof converter.service !== 'function') expect.unreachable('vacuum changeToMode service must be a function');
        const state = { attributes: { supported_features: VacuumEntityFeature.RETURN_HOME } } as HassState;
        expect(converter.service({ newMode: 1 }, undefined, { currentMode: 2 }, state)).toBe('return_to_base');
        expect(converter.service({ newMode: 2 }, undefined, { currentMode: 1 }, state)).toBe('start');
        expect(converter.service({ newMode: 1 }, undefined, { currentMode: 1 }, state)).toBeUndefined();
        expect(converter.service({ newMode: 3 }, undefined, { currentMode: 1 }, state)).toBeUndefined();
        expect(
          converter.service({ newMode: 1 }, undefined, { currentMode: 2 }, {
            attributes: { supported_features: VacuumEntityFeature.STOP + VacuumEntityFeature.PAUSE },
          } as HassState),
        ).toBe('stop');
        expect(converter.service({ newMode: 1 }, undefined, { currentMode: 2 }, { attributes: { supported_features: VacuumEntityFeature.PAUSE } } as HassState)).toBe('pause');
        expect(converter.service({ newMode: 1 }, undefined, { currentMode: 2 }, { attributes: {} } as HassState)).toBeUndefined();
        expect(converter.service({ newMode: 1 }, undefined, { currentMode: 2 })).toBeUndefined();
      }
      if (converter.command === 'pause' && converter.domain === 'vacuum') {
        if (typeof converter.service !== 'function') expect.unreachable('vacuum pause service must be a function');
        expect(converter.service({}, undefined, {}, { attributes: { supported_features: VacuumEntityFeature.PAUSE + VacuumEntityFeature.STOP } } as HassState)).toBe('pause');
        expect(converter.service({}, undefined, {}, { attributes: { supported_features: VacuumEntityFeature.STOP } } as HassState)).toBe('stop');
        expect(converter.service({}, undefined, {}, { attributes: { supported_features: VacuumEntityFeature.START } } as HassState)).toBe('pause');
        expect(converter.service({}, undefined, {})).toBe('pause');
      }
      if (converter.command === 'goHome' && converter.domain === 'vacuum') {
        if (typeof converter.service !== 'function') expect.unreachable('vacuum goHome service must be a function');
        expect(converter.service({}, undefined, {}, { attributes: { supported_features: VacuumEntityFeature.RETURN_HOME } } as HassState)).toBe('return_to_base');
        expect(converter.service({}, undefined, {}, { attributes: { supported_features: VacuumEntityFeature.START } } as HassState)).toBeUndefined();
        expect(converter.service({}, undefined, {})).toBeUndefined();
      }
    });
  });

  it('should verify the hassSubscribeConverter converter', () => {
    hassSubscribeConverter.forEach((converter) => {
      expect(converter.domain.length).toBeGreaterThan(0);
      if (converter.domain === 'fan' && converter.service === 'turn_on' && converter.with === 'preset_mode' && converter.converter) {
        expect(converter.converter(FanControl.FanMode.Low)).toBe('low');
        expect(converter.converter(FanControl.FanMode.Medium)).toBe('medium');
        expect(converter.converter(FanControl.FanMode.High)).toBe('high');
        expect(converter.converter(FanControl.FanMode.Auto)).toBe('auto');
        // oxlint-disable-next-line typescript/no-deprecated
        expect(converter.converter(FanControl.FanMode.Smart)).toBe('auto');
        // oxlint-disable-next-line typescript/no-deprecated
        expect(converter.converter(FanControl.FanMode.On)).toBe('auto');
        expect(converter.converter(10)).toBe(null);
      }
      if (converter.domain === 'fan' && converter.service === 'turn_on' && converter.with === 'percentage' && converter.converter) {
        expect(converter.converter(0)).toBe(null);
        expect(converter.converter(10)).toBe(10);
      }
      if (converter.domain === 'fan' && converter.service === 'set_direction' && converter.converter) {
        expect(converter.converter(FanControl.AirflowDirection.Forward)).toBe('forward');
        expect(converter.converter(FanControl.AirflowDirection.Reverse)).toBe('reverse');
      }
      if (converter.domain === 'fan' && converter.service === 'oscillate' && converter.converter) {
        expect(converter.converter({ rockRound: true } as any)).toBe(true);
        expect(converter.converter({ rockRound: false } as any)).toBe(false);
      }
      if (converter.domain === 'climate' && converter.service === 'set_hvac_mode' && converter.converter) {
        expect(converter.converter(Thermostat.SystemMode.Auto)).toBe('heat_cool');
        expect(converter.converter(Thermostat.SystemMode.Cool)).toBe('cool');
        expect(converter.converter(Thermostat.SystemMode.Heat)).toBe('heat');
        expect(converter.converter(Thermostat.SystemMode.Off)).toBe(null);
        expect(converter.converter(10)).toBe(null);
      }
      if (converter.domain === 'climate' && converter.service === 'set_temperature' && converter.converter) {
        HomeAssistant.hassConfig = {
          unit_system: {
            temperature: UnitOfTemperature.FAHRENHEIT,
          } as HassUnitSystem,
        } as HassConfig;
        expect(converter.converter(2250)).toBe(72.5);
        HomeAssistant.hassConfig = {
          unit_system: {
            temperature: UnitOfTemperature.CELSIUS,
          } as HassUnitSystem,
        } as HassConfig;
        expect(converter.converter(1000)).toBe(10);
      }
    });
  });

  it('temperature sensor converter boundary cases (line 288)', () => {
    const c = hassDomainSensorsConverter.find((x) => x.domain === 'sensor' && x.withDeviceClass === 'temperature' && x.attribute === 'measuredValue');
    expect(c).toBeDefined();
    if (!c) return;
    expect(c.converter(-148, '°F')).toBe(-10000); // lower bound
    expect(c.converter(212, '°F')).toBe(10000); // upper bound
    expect(c.converter(-149, '°F')).toBe(null); // below bound
    expect(c.converter(213, '°F')).toBe(null); // above bound
  });

  it('fan preset subscribe maps smart/on to auto (line 376)', () => {
    const c = hassSubscribeConverter.find((x) => x.domain === 'fan' && x.service === 'turn_on' && x.with === 'preset_mode');
    expect(c).toBeDefined();
    if (!c?.converter) return;
    // oxlint-disable-next-line typescript/no-deprecated
    expect(c.converter(FanControl.FanMode.Smart)).toBe('auto');
    // oxlint-disable-next-line typescript/no-deprecated
    expect(c.converter(FanControl.FanMode.On)).toBe('auto');
  });

  it('fan preset subscribe invalid value returns null (line 379)', () => {
    const c = hassSubscribeConverter.find((x) => x.domain === 'fan' && x.service === 'turn_on' && x.with === 'preset_mode');
    expect(c).toBeDefined();
    if (!c?.converter) return;
    expect(c.converter(-1 as any)).toBe(null); // below range
    expect(c.converter(999 as any)).toBe(null); // above range
  });

  describe('convertMatterXYToHA', () => {
    it('should convert 0,0 to [0,0]', () => {
      expect(convertMatterXYToHA(0, 0)).toEqual([0, 0]);
    });
    it('should convert max values to [0.9962, 0.9962]', () => {
      expect(convertMatterXYToHA(65279, 65279)).toEqual([0.9961, 0.9961]);
    });
    it('should convert mid values', () => {
      expect(convertMatterXYToHA(32768, 32768)).toEqual([0.5, 0.5]);
    });
    it('should handle floats and round to 4 decimals', () => {
      expect(convertMatterXYToHA(12345, 54321)).toEqual([Number.parseFloat((12345 / 65536).toFixed(4)), Number.parseFloat((54321 / 65536).toFixed(4))]);
    });
    it('should clamp negative X and valid Y', () => {
      expect(convertMatterXYToHA(-10, 100)).toEqual([0, Number.parseFloat((100 / 65536).toFixed(4))]);
    });
    it('should clamp valid X and Y above max', () => {
      expect(convertMatterXYToHA(100, 70000)).toEqual([Number.parseFloat((100 / 65536).toFixed(4)), Number.parseFloat((65279 / 65536).toFixed(4))]);
    });
    it('should clamp X below min and Y above max', () => {
      expect(convertMatterXYToHA(-5, 70000)).toEqual([0, Number.parseFloat((65279 / 65536).toFixed(4))]);
    });
    it('should clamp X above max and Y below min', () => {
      expect(convertMatterXYToHA(70000, -5)).toEqual([Number.parseFloat((65279 / 65536).toFixed(4)), 0]);
    });
  });

  describe('convertHAXYToMatter', () => {
    it('should convert [0,0] to {currentX:0,currentY:0}', () => {
      expect(convertHAXYToMatter([0, 0])).toEqual({ currentX: 0, currentY: 0 });
    });
    it('should convert [1,1] to {currentX:65279,currentY:65279}', () => {
      expect(convertHAXYToMatter([1, 1])).toEqual({ currentX: 65279, currentY: 65279 });
    });
    it('should convert [0.5,0.5] to correct mid values', () => {
      const mid = Math.round(0.5 * 65536);
      expect(convertHAXYToMatter([0.5, 0.5])).toEqual({ currentX: mid, currentY: mid });
    });
    it('should clamp values above 1 to 65279', () => {
      expect(convertHAXYToMatter([2, 2])).toEqual({ currentX: 65279, currentY: 65279 });
    });
    it('should handle negative values (resulting in 0)', () => {
      expect(convertHAXYToMatter([-1, -1])).toEqual({ currentX: 0, currentY: 0 });
    });
    it('should handle floats and round', () => {
      const x = 0.1234;
      const y = 0.9876;
      const expectedX = Math.round(x * 65536);
      let expectedY = Math.round(y * 65536);
      if (expectedY > 65279) expectedY = 65279;
      expect(convertHAXYToMatter([x, y])).toEqual({ currentX: expectedX, currentY: expectedY });
    });
    it('should clamp X below 0 and Y above 1', () => {
      expect(convertHAXYToMatter([-0.5, 1.5])).toEqual({ currentX: 0, currentY: 65279 });
    });
    it('should clamp X above 1 and Y below 0', () => {
      expect(convertHAXYToMatter([2, -1])).toEqual({ currentX: 65279, currentY: 0 });
    });
    it('should clamp X valid and Y above 1', () => {
      const x = 0.5;
      expect(convertHAXYToMatter([x, 2])).toEqual({ currentX: Math.round(x * 65536), currentY: 65279 });
    });
    it('should clamp X below 0 and Y valid', () => {
      const y = 0.5;
      expect(convertHAXYToMatter([-2, y])).toEqual({ currentX: 0, currentY: Math.round(y * 65536) });
    });
  });

  describe('convertHAFanPresetModesToMatter', () => {
    it('should return OffLowMedHighAuto for low, medium, high and auto', () => {
      expect(convertHAFanPresetModesToMatter(['low', 'medium', 'high', 'auto'])).toBe(FanControl.FanModeSequence.OffLowMedHighAuto);
    });
    it('should return OffLowHighAuto for low, high and auto', () => {
      expect(convertHAFanPresetModesToMatter(['low', 'high', 'auto'])).toBe(FanControl.FanModeSequence.OffLowHighAuto);
    });
    it('should return OffHighAuto for high and auto only', () => {
      expect(convertHAFanPresetModesToMatter(['high', 'auto'])).toBe(FanControl.FanModeSequence.OffHighAuto);
    });
    it('should return OffLowMedHigh for low, medium and high without auto', () => {
      expect(convertHAFanPresetModesToMatter(['low', 'medium', 'high'])).toBe(FanControl.FanModeSequence.OffLowMedHigh);
    });
    it('should return OffLowHigh for low and high without auto', () => {
      expect(convertHAFanPresetModesToMatter(['low', 'high'])).toBe(FanControl.FanModeSequence.OffLowHigh);
    });
    it('should return OffHigh for high only without auto', () => {
      expect(convertHAFanPresetModesToMatter(['high'])).toBe(FanControl.FanModeSequence.OffHigh);
    });
    it('should return OffHigh for an empty preset_modes array', () => {
      expect(convertHAFanPresetModesToMatter([])).toBe(FanControl.FanModeSequence.OffHigh);
    });
    it('should return OffHigh for a null preset_modes', () => {
      expect(convertHAFanPresetModesToMatter(null)).toBe(FanControl.FanModeSequence.OffHigh);
    });
  });

  describe('convertHAFanPresetModeToMatter', () => {
    it('should return Low for low', () => {
      expect(convertHAFanPresetModeToMatter('low')).toBe(FanControl.FanMode.Low);
    });
    it('should return Medium for medium', () => {
      expect(convertHAFanPresetModeToMatter('medium')).toBe(FanControl.FanMode.Medium);
    });
    it('should return High for high', () => {
      expect(convertHAFanPresetModeToMatter('high')).toBe(FanControl.FanMode.High);
    });
    it('should return Auto for auto', () => {
      expect(convertHAFanPresetModeToMatter('auto')).toBe(FanControl.FanMode.Auto);
    });
    it('should return Off for an unrecognized preset_mode', () => {
      expect(convertHAFanPresetModeToMatter('natural_wind' as any)).toBe(FanControl.FanMode.Off);
      expect(convertHAFanPresetModeToMatter('sleep_wind' as any)).toBe(FanControl.FanMode.Off);
      expect(convertHAFanPresetModeToMatter('other' as any)).toBe(FanControl.FanMode.Off);
    });
    it('should return Off for a null preset_mode', () => {
      expect(convertHAFanPresetModeToMatter(null)).toBe(FanControl.FanMode.Off);
    });
    it('should return Off for an invalid string length', () => {
      expect(convertHAFanPresetModeToMatter('' as any)).toBe(FanControl.FanMode.Off);
      expect(convertHAFanPresetModeToMatter('x' as any)).toBe(FanControl.FanMode.Off);
    });
  });

  describe('convertHAClimateAutoToMatter', () => {
    it('should return Auto when the endpoint has the AutoMode feature', () => {
      const state = { state: 'auto', attributes: {} } as unknown as HassState;
      expect(convertHAClimateAutoToMatter({ autoMode: true, heating: true, cooling: true }, Thermostat.SystemMode.Off, state)).toBe(Thermostat.SystemMode.Auto);
    });

    it('should return Heat when the endpoint is heating only', () => {
      const state = { state: 'auto', attributes: {} } as unknown as HassState;
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: false }, Thermostat.SystemMode.Off, state)).toBe(Thermostat.SystemMode.Heat);
    });

    it('should return Cool when the endpoint is cooling only', () => {
      const state = { state: 'auto', attributes: {} } as unknown as HassState;
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: false, cooling: true }, Thermostat.SystemMode.Off, state)).toBe(Thermostat.SystemMode.Cool);
    });

    it('should return undefined when the endpoint has neither heating nor cooling', () => {
      const state = { state: 'auto', attributes: {} } as unknown as HassState;
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: false, cooling: false }, Thermostat.SystemMode.Off, state)).toBeUndefined();
    });

    it('should follow hvac_action when the endpoint is heating and cooling without AutoMode', () => {
      const heating = { state: 'auto', attributes: { hvac_action: 'heating' } } as unknown as HassState;
      const cooling = { state: 'auto', attributes: { hvac_action: 'cooling' } } as unknown as HassState;
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, Thermostat.SystemMode.Cool, heating)).toBe(Thermostat.SystemMode.Heat);
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, Thermostat.SystemMode.Heat, cooling)).toBe(Thermostat.SystemMode.Cool);
    });

    it('should return undefined when idle and the current systemMode is Heat or Cool', () => {
      const state = { state: 'auto', attributes: { hvac_action: 'idle', temperature: 18, current_temperature: 22 } } as unknown as HassState;
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, Thermostat.SystemMode.Heat, state)).toBeUndefined();
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, Thermostat.SystemMode.Cool, state)).toBeUndefined();
    });

    it('should return Heat when idle, the current systemMode is Off and the target is not below the current temperature', () => {
      const above = { state: 'auto', attributes: { hvac_action: 'idle', temperature: 21, current_temperature: 19 } } as unknown as HassState;
      const equal = { state: 'auto', attributes: { hvac_action: 'idle', temperature: 21, current_temperature: 21 } } as unknown as HassState;
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, Thermostat.SystemMode.Off, above)).toBe(Thermostat.SystemMode.Heat);
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, Thermostat.SystemMode.Off, equal)).toBe(Thermostat.SystemMode.Heat);
    });

    it('should return Cool when idle, the current systemMode is Off or unknown and the target is below the current temperature', () => {
      const state = { state: 'auto', attributes: { hvac_action: 'idle', temperature: 20, current_temperature: 23 } } as unknown as HassState;
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, Thermostat.SystemMode.Off, state)).toBe(Thermostat.SystemMode.Cool);
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, undefined, state)).toBe(Thermostat.SystemMode.Cool);
    });

    it('should return undefined when the current systemMode is Off and a temperature is missing', () => {
      const noCurrent = { state: 'auto', attributes: { hvac_action: 'idle', temperature: 21 } } as unknown as HassState;
      const noTarget = { state: 'auto', attributes: { hvac_action: 'idle', current_temperature: 19 } } as unknown as HassState;
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, Thermostat.SystemMode.Off, noCurrent)).toBeUndefined();
      expect(convertHAClimateAutoToMatter({ autoMode: false, heating: true, cooling: true }, Thermostat.SystemMode.Off, noTarget)).toBeUndefined();
    });
  });

  it('should evaluate executesIfOff', () => {
    const createEndpoint = (onOff?: boolean, executeIfOff?: boolean, colorExecuteIfOff?: boolean): any => ({
      hasClusterServer: (cluster: unknown) =>
        (cluster === OnOff && onOff !== undefined) || (cluster === LevelControl && executeIfOff !== undefined) || (cluster === ColorControl && colorExecuteIfOff !== undefined),
      getAttribute: (cluster: unknown, attr: string): unknown => {
        if (cluster === OnOff && attr === 'onOff') return onOff;
        if (cluster === LevelControl && attr === 'options') return { executeIfOff };
        if (cluster === ColorControl && attr === 'options') return { executeIfOff: colorExecuteIfOff };
        return null;
      },
    });

    expect(executesIfOff({}, createEndpoint(), LevelControl)).toBe(true);
    expect(executesIfOff({}, createEndpoint(true), LevelControl)).toBe(true);
    expect(executesIfOff({}, createEndpoint(false), LevelControl)).toBe(false);
    expect(executesIfOff({}, createEndpoint(false, false), LevelControl)).toBe(false);
    expect(executesIfOff({}, createEndpoint(false, true), LevelControl)).toBe(true);
    expect(executesIfOff({}, createEndpoint(false, false, true), ColorControl)).toBe(true);
    expect(executesIfOff({}, createEndpoint(false, true, false), ColorControl)).toBe(false);
    expect(executesIfOff({ optionsMask: { executeIfOff: true }, optionsOverride: { executeIfOff: true } }, createEndpoint(false, false), LevelControl)).toBe(true);
    expect(executesIfOff({ optionsMask: { executeIfOff: true }, optionsOverride: { executeIfOff: false } }, createEndpoint(false, true), LevelControl)).toBe(false);
  });
});
