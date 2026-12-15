/**
 * @file src/converters.ts
 * @description This file contains the HomeAssistantPlatform converters.
 * @author Luca Liguori
 * @created 2024-09-13
 * @version 1.3.0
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

/* oxlint-disable typescript/no-explicit-any */
/* oxlint-disable typescript/no-unsafe-enum-comparison */

import {
  airQualitySensor,
  basicVideoPlayer,
  colorTemperatureLight,
  type CommandHandlers,
  contactSensor,
  type DeviceTypeDefinition,
  dimmableLight,
  doorLock,
  electricalSensor,
  extendedColorLight,
  fan,
  humiditySensor,
  lightSensor,
  type MatterbridgeEndpoint,
  modeSelect,
  occupancySensor,
  onOffLight,
  onOffPlugInUnit,
  powerSource,
  pressureSensor,
  roboticVacuumCleaner,
  smokeCoAlarm,
  temperatureSensor,
  thermostat,
  waterFreezeDetector,
  waterLeakDetector,
  waterValve,
  windowCovering,
} from 'matterbridge';
import {
  AirQuality,
  BooleanState,
  CarbonDioxideConcentrationMeasurement,
  CarbonMonoxideConcentrationMeasurement,
  ColorControl,
  DoorLock,
  ElectricalEnergyMeasurement,
  ElectricalPowerMeasurement,
  FanControl,
  FormaldehydeConcentrationMeasurement,
  IlluminanceMeasurement,
  LevelControl,
  MediaPlayback,
  ModeSelect,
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
  RvcOperationalState,
  RvcRunMode,
  SmokeCoAlarm,
  TemperatureMeasurement,
  Thermostat,
  TotalVolatileOrganicCompoundsConcentrationMeasurement,
  ValveConfigurationAndControl,
  WindowCovering,
} from 'matterbridge/matter/clusters';
import type { ClusterId } from 'matterbridge/matter/types';
import { isValidArray, isValidBoolean, isValidNumber, isValidString } from 'matterbridge/utils';

import { ColorMode, CoverEntityFeature, type HassState, type HassStateFanAttributes, HVACAction, HVACMode, UnitOfTemperature, VacuumEntityFeature } from './haTypes.js';
import { HomeAssistant } from './homeAssistant.js';

/**
 * Returns the names of enabled bit-flag features for any numeric enum.
 *
 * @template T
 * @param {T} featureEnum - The enum containing bit-flag values.
 * @param {number | undefined} supported_features - The bitmask to decode.
 * @returns {string[]} Array of feature names enabled in the mask.
 *
 * @example
 * const names = getFeatureNames(FanEntityFeature, 63);
 * // names = ['SET_SPEED', 'DIRECTION', 'OSCILLATE', 'PRESET_MODE', 'TIMER', 'NATURAL_WIND']
 */
export function getFeatureNames<T extends Record<string, number | string>>(featureEnum: T, supported_features: number | undefined): string[] {
  if (supported_features === undefined) return [];
  return (
    Object.entries(featureEnum)
      // oxlint-disable-next-line no-bitwise
      .filter(([_, value]) => typeof value === 'number' && (supported_features & value) !== 0)
      .map(([key]) => key)
  );
}

/**
 * Checks whether a Home Assistant entity advertises a feature in its supported_features bitmask.
 *
 * @param {HassState | undefined} state - The Home Assistant state of the entity.
 * @param {number} feature - The feature bit to check (e.g. VacuumEntityFeature.RETURN_HOME).
 * @returns {boolean} True if supported_features is a valid number and has the feature bit set, false otherwise.
 */
function supportsEntityFeature(state: HassState | undefined, feature: number): boolean {
  const supportedFeatures = state?.attributes.supported_features;
  if (!isValidNumber(supportedFeatures)) return false;
  // oxlint-disable-next-line no-bitwise
  return (supportedFeatures & feature) !== 0;
}

/**
 * Returns the Home Assistant vacuum service that stops cleaning when the RVC Run Mode changes to Idle.
 *
 * @param {HassState | undefined} state - The Home Assistant state of the vacuum entity.
 * @returns {string | undefined} 'return_to_base' if RETURN_HOME is supported, else 'stop' if STOP is supported, else 'pause' if PAUSE is supported, otherwise undefined.
 */
function getVacuumIdleService(state: HassState | undefined): string | undefined {
  if (supportsEntityFeature(state, VacuumEntityFeature.RETURN_HOME)) return 'return_to_base';
  if (supportsEntityFeature(state, VacuumEntityFeature.STOP)) return 'stop';
  if (supportsEntityFeature(state, VacuumEntityFeature.PAUSE)) return 'pause';
  return undefined;
}

/**
 * Returns the Home Assistant vacuum service for the RVC Operational State Pause command.
 *
 * @param {HassState | undefined} state - The Home Assistant state of the vacuum entity.
 * @returns {string} 'stop' if the vacuum supports STOP but not PAUSE (vacuum.pause would do nothing), otherwise 'pause'.
 */
function getVacuumPauseService(state: HassState | undefined): string {
  if (!supportsEntityFeature(state, VacuumEntityFeature.PAUSE) && supportsEntityFeature(state, VacuumEntityFeature.STOP)) return 'stop';
  return 'pause';
}

/**
 * Detects the lift and tilt capabilities of a Home Assistant cover from its supported features and position attributes.
 *
 * @param {HassState['attributes']} attributes - The attributes of the cover state.
 * @returns {{ lift: boolean; tilt: boolean }} The detected capabilities. A cover with no detectable capability is reported as lift only.
 */
export function getCoverCapabilities(attributes: HassState['attributes']): { lift: boolean; tilt: boolean } {
  const features = isValidNumber(attributes.supported_features) ? attributes.supported_features : 0;
  const liftFeatures = CoverEntityFeature.OPEN + CoverEntityFeature.CLOSE + CoverEntityFeature.SET_POSITION + CoverEntityFeature.STOP;
  const tiltFeatures = CoverEntityFeature.OPEN_TILT + CoverEntityFeature.CLOSE_TILT + CoverEntityFeature.STOP_TILT + CoverEntityFeature.SET_TILT_POSITION;
  // oxlint-disable-next-line no-bitwise
  const lift = (features & liftFeatures) !== 0 || isValidNumber(attributes.current_position);
  // oxlint-disable-next-line no-bitwise
  const tilt = (features & tiltFeatures) !== 0 || isValidNumber(attributes.current_tilt_position);
  return { lift: lift || !tilt, tilt };
}

/**
 * Converts mireds to kelvin.
 *
 * @param {number} mired - The mired value to convert.
 * @param {'floor' | 'ceil'} round - The rounding method to use (optional).
 * @returns {number} The converted kelvin value.
 *
 * @remarks
 * HomeAssistant uses always floor.
 */
export function miredsToKelvin(mired: number, round?: 'floor' | 'ceil'): number {
  if (round === 'floor') return Math.floor(1000000 / mired);
  else if (round === 'ceil') return Math.ceil(1000000 / mired);
  else return Math.round(1000000 / mired);
}

/**
 * Converts kelvin to mireds.
 *
 * @param {number} kelvin - The kelvin value to convert.
 * @param {'floor' | 'ceil'} round - The rounding method to use (optional).
 * @returns {number} The converted mired value.
 *
 * @remarks
 * HomeAssistant uses always floor.
 */
export function kelvinToMireds(kelvin: number, round?: 'floor' | 'ceil'): number {
  if (round === 'floor') return clamp(Math.floor(1000000 / kelvin), 1, 65279);
  else if (round === 'ceil') return clamp(Math.ceil(1000000 / kelvin), 1, 65279);
  else return clamp(Math.round(1000000 / kelvin), 1, 65279);
}

/**
 * Clamp a number between a minimum and maximum value
 *
 * @param {number} value - The number to clamp
 * @param {number} min - The minimum value
 * @param {number} max - The maximum value
 * @returns {number} The clamped value
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Round a number to the number of digits specified
 *
 * @param {number} value - The number to round
 * @param {number} digits - The number of digits to round to
 * @returns {number} The rounded number
 */
export function roundTo(value: number, digits: number): number {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

/**
 * Convert Fahrenheit to Celsius
 *
 * @param {number} value - Temperature
 * @param {string} [unit] - Optional unit of measurement, if provided it should be '°C' or '°F'
 * @returns {number} Temperature in Celsius
 */
export function temp(value: number, unit?: string): number {
  if (unit === UnitOfTemperature.FAHRENHEIT) return ((value - 32) * 5) / 9;
  return value; // If no unit is provided or it is not '°F', return the value as is
}

/**
 * Convert Celsius to Fahrenheit if the config.unit_system.temperature is '°F'
 *
 * @param {number} value - Temperature
 * @returns {number} Temperature in Fahrenheit
 */
export function tempToFahrenheit(value: number): number {
  if (HomeAssistant.hassConfig?.unit_system.temperature === UnitOfTemperature.FAHRENHEIT) return (value * 9) / 5 + 32;
  return value; // If no unit is provided or it is not '°F', return the value as is
}

/**
 * Convert pressure value to hPa (hectopascal)
 * If the unit is 'hPa', it returns the value as is.
 *
 * @param {number} value - Pressure value to convert
 * @param {string} unit - Unit of measurement
 * @returns {number | null} Pressure in hPa, or null if the unit is not recognized
 */
export function pressure(value: number, unit?: string): number | null {
  if (unit === 'hPa') {
    return value;
  }
  if (unit === 'kPa') {
    return value * 10;
  }
  if (unit === 'inHg') {
    return Math.round(value * 33.8639);
  }
  if (unit === 'psi') {
    return Math.round(value * 68.9475729318);
  }
  return null;
}

/**
 * Convert AQI value to corresponding AirQuality enum
 * If the value is a string, it will be converted to lowercase and matched against known AQI levels.
 * If the value is a number, it will be checked against AQI ranges.
 *
 * @param {number | string} value - AQI value or string representation of AQI level
 * @param {string} _unit - Unit of measurement, expected to be 'AQI'
 * @returns {number | null} Corresponding AirQuality enum value or null if invalid
 */
export function aqi(value: number | string, _unit?: string): number | null {
  // console.log(`Converting AQI value(${typeof value}): ${value} with unit: ${unit}`);
  if (typeof value === 'string') {
    // oxlint-disable-next-line no-param-reassign
    value = value.toLowerCase();
    if (value === 'excellent') return AirQuality.AirQualityEnum.Good;
    if (value === 'healthy') return AirQuality.AirQualityEnum.Good;
    if (value === 'fine') return AirQuality.AirQualityEnum.Good;
    if (value === 'good') return AirQuality.AirQualityEnum.Good;
    if (value === 'fair') return AirQuality.AirQualityEnum.Fair;
    if (value === 'moderate') return AirQuality.AirQualityEnum.Moderate;
    if (value === 'poor') return AirQuality.AirQualityEnum.Poor;
    if (value === 'unhealthy_for_sensitive_groups') return AirQuality.AirQualityEnum.Poor;
    if (value === 'very_poor') return AirQuality.AirQualityEnum.VeryPoor;
    if (value === 'unhealthy') return AirQuality.AirQualityEnum.VeryPoor;
    if (value === 'extremely_poor') return AirQuality.AirQualityEnum.ExtremelyPoor;
    if (value === 'very_unhealthy') return AirQuality.AirQualityEnum.ExtremelyPoor;
    if (value === 'hazardous') return AirQuality.AirQualityEnum.ExtremelyPoor;
    return null;
  }
  if (isValidNumber(value, 0, 500)) {
    return Math.round((value / 500) * 5 + 1);
  }
  return null;
}

/**
 * Converts Matter currentX/currentY to Home Assistant xy_color format.
 *
 * The value of x shall be related to the CurrentX attribute by the relationship
 * x = "CurrentX" / 65536
 * where CurrentX is in the range from 0 to 65279 inclusive.
 *
 * The value of y shall be related to the CurrentY attribute by the relationship
 * y = "CurrentY" / 65536
 * where CurrentY is in the range from 0 to 65279 inclusive.
 *
 * It clamps the input values to the range [0, 65279] and normalizes them to [0.0, 1.0].
 *
 * @param {number} currentX - The current X value (range 0–65279).
 * @param {number} currentY - The current Y value (range 0–65279).
 * @returns {[number, number]} - Normalized xy_color tuple for Home Assistant.
 */
export function convertMatterXYToHA(currentX: number, currentY: number): [number, number] {
  const SCALE = 65536;
  const MAX = 65279;
  const MIN = 0;
  // Clamp input values to [0, 65279]
  const safeX = Math.max(MIN, Math.min(currentX, MAX));
  const safeY = Math.max(MIN, Math.min(currentY, MAX));
  const x = Number.parseFloat((safeX / SCALE).toFixed(4));
  const y = Number.parseFloat((safeY / SCALE).toFixed(4));
  return [x, y];
}

/**
 * Converts Home Assistant xy_color to Matter currentX/currentY format.
 * It clamps the input values to the range [0.0, 1.0] and scales them to the Matter range [0, 65279].
 *
 * @param {[number, number]} xyColor - Normalized xy_color tuple (range 0.0–1.0).
 * @returns {{ currentX: number, currentY: number }} - Scaled Matter values.
 */
export function convertHAXYToMatter(xyColor: [number, number]): { currentX: number; currentY: number } {
  const SCALE = 65536;
  const MAX_MATTER_VALUE = 65279;
  // Clamp xyColor values to [0, 1]
  const safeX = Math.max(0, Math.min(xyColor[0], 1));
  const safeY = Math.max(0, Math.min(xyColor[1], 1));
  const rawX = Math.round(safeX * SCALE);
  const rawY = Math.round(safeY * SCALE);
  const currentX = Math.min(rawX, MAX_MATTER_VALUE);
  const currentY = Math.min(rawY, MAX_MATTER_VALUE);
  return { currentX, currentY };
}

/**
 * Pick the FanModeSequence that best matches the fan's preset_modes: the supported speed steps (low/medium/high)
 * select the base sequence, and whether 'auto' is among the preset_modes selects the Auto-conformant variant.
 *
 * @param {HassStateFanAttributes['preset_modes']} presetModes The preset_modes attribute of the Home Assistant fan entity.
 * @returns {FanControl.FanModeSequence} The FanModeSequence matching the supported speed steps, with or without Auto.
 */
export function convertHAFanPresetModesToMatter(presetModes: HassStateFanAttributes['preset_modes']): FanControl.FanModeSequence {
  const modes = presetModes ?? [];
  const hasAuto = modes.includes('auto');
  const hasLow = modes.includes('low');
  const hasMedium = modes.includes('medium');
  if (hasAuto) {
    if (hasLow && hasMedium) return FanControl.FanModeSequence.OffLowMedHighAuto;
    if (hasLow) return FanControl.FanModeSequence.OffLowHighAuto;
    return FanControl.FanModeSequence.OffHighAuto;
  }
  if (hasLow && hasMedium) return FanControl.FanModeSequence.OffLowMedHigh;
  if (hasLow) return FanControl.FanModeSequence.OffLowHigh;
  return FanControl.FanModeSequence.OffHigh;
}

/**
 * Convert a Home Assistant fan preset_mode to the corresponding Matter FanMode.
 *
 * @param {HassStateFanAttributes['preset_mode']} presetMode The preset_mode attribute of the Home Assistant fan entity.
 * @returns {FanControl.FanMode} The matching FanMode, or FanControl.FanMode.Off when the preset_mode is not recognized.
 */
export function convertHAFanPresetModeToMatter(presetMode: HassStateFanAttributes['preset_mode']): FanControl.FanMode {
  if (!isValidString(presetMode, 3, 6)) return FanControl.FanMode.Off;
  if (presetMode === 'low') return FanControl.FanMode.Low;
  if (presetMode === 'medium') return FanControl.FanMode.Medium;
  if (presetMode === 'high') return FanControl.FanMode.High;
  if (presetMode === 'auto') return FanControl.FanMode.Auto;
  return FanControl.FanMode.Off;
}

/**
 * Thermostat features of a Matter endpoint, as created from the hvac_modes of the Home Assistant climate entity.
 */
export interface ThermostatFeatures {
  /** The endpoint has the AutoMode feature (created from hvac_modes with heat_cool). */
  autoMode: boolean;
  /** The endpoint has the Heating feature. */
  heating: boolean;
  /** The endpoint has the Cooling feature. */
  cooling: boolean;
}

/**
 * Convert the Home Assistant climate 'auto' state (the device follows its own schedule or logic) to a Matter Thermostat systemMode.
 * Matter has no schedule mode, so 'auto' is reported as the mode the thermostat can actually run in, based on the features
 * the endpoint was created with (not on the live hvac_modes, which could ask for a mode the endpoint doesn't support):
 * - AutoMode: Auto.
 * - Heating only: Heat.
 * - Cooling only: Cool.
 * - Heating and cooling without AutoMode: follow hvac_action (heating => Heat, cooling => Cool), otherwise keep the current
 *   systemMode unless it's Off, otherwise compare the target temperature with the current temperature (target >= current => Heat, otherwise Cool).
 * - No heating and no cooling: leave systemMode unchanged.
 *
 * @param {ThermostatFeatures} features The Thermostat features of the endpoint.
 * @param {Thermostat.SystemMode | undefined} currentSystemMode The current systemMode of the endpoint.
 * @param {HassState} state The new Home Assistant state of the climate entity (state 'auto').
 * @returns {Thermostat.SystemMode | undefined} The systemMode to set, or undefined to leave systemMode unchanged.
 */
export function convertHAClimateAutoToMatter(
  features: ThermostatFeatures,
  currentSystemMode: Thermostat.SystemMode | undefined,
  state: HassState,
): Thermostat.SystemMode | undefined {
  // The thermostat can switch between heating and cooling by itself: this is the Matter equivalent.
  if (features.autoMode) return Thermostat.SystemMode.Auto;
  // Single mode thermostats: 'auto' can only run in that mode.
  if (features.heating && !features.cooling) return Thermostat.SystemMode.Heat;
  if (features.cooling && !features.heating) return Thermostat.SystemMode.Cool;
  // Neither heating nor cooling: nothing sensible to report.
  if (!features.heating || !features.cooling) return undefined;

  // Heating and cooling without AutoMode: 1) use what the device is doing right now.
  if (state.attributes['hvac_action'] === HVACAction.HEATING) return Thermostat.SystemMode.Heat;
  if (state.attributes['hvac_action'] === HVACAction.COOLING) return Thermostat.SystemMode.Cool;
  // 2) The device is idle (or doesn't report hvac_action): keep the current mode if it's an active one.
  if (currentSystemMode !== undefined && currentSystemMode !== Thermostat.SystemMode.Off) return undefined;
  // 3) The current mode is Off: guess the direction from the target and current temperatures (same unit, no conversion needed).
  const target = state.attributes['temperature'];
  const current = state.attributes['current_temperature'];
  if (!isValidNumber(target) || !isValidNumber(current)) return undefined;
  return target >= current ? Thermostat.SystemMode.Heat : Thermostat.SystemMode.Cool;
}

/**
 * Returns the selected Home Assistant option for a Matter mode change request.
 *
 * @param {Record<string, unknown>} request - Matter command payload containing the target mode index.
 * @param {number} [request.newMode] - One-based mode index received from Matter.
 * @param {HassState | undefined} state - Current Home Assistant state containing the available options.
 * @returns {{ option: string } | undefined} The mapped option payload, or undefined when the request is invalid.
 */
function getSelectOptionFromMode(request: Record<string, unknown>, state: HassState | undefined): { option: string } | undefined {
  const options = state?.attributes?.options;
  const newMode = request['newMode'];

  if (!isValidNumber(newMode, 1)) {
    return undefined;
  }

  const optionIndex = newMode - 1;

  if (!isValidArray(options, 1) || !isValidNumber(optionIndex, 0, options.length - 1) || !isValidString(options[optionIndex], 1)) {
    return undefined;
  }

  return { option: options[optionIndex] };
}

/**
 * Determines whether a LevelControl or ColorControl command executes while the endpoint is off,
 * mirroring Matterbridge's LevelControlServer and ColorControlServer executeIfOff evaluation.
 *
 * @remarks
 * Matter 1.6.1 Application Cluster Specification § 1.6.6.9 (Level Control Options Attribute) and § 3.2.7.11 (Color Control Options Attribute):
 * "Command execution SHALL NOT continue beyond the Options processing if all of these criteria are true:
 * - The On/Off cluster exists on the same endpoint as this cluster.
 * - The OnOff attribute of the On/Off cluster, on this endpoint, is FALSE.
 * - The value of the ExecuteIfOff bit is 0."
 *
 * @param {Partial<Pick<LevelControl.StopRequest, 'optionsMask' | 'optionsOverride'>>} request - The command request containing optionsMask and optionsOverride.
 * @param {MatterbridgeEndpoint} endpoint - The Matterbridge endpoint to check the OnOff and LevelControl/ColorControl cluster states on.
 * @param {typeof LevelControl | typeof ColorControl} cluster - The cluster whose options.executeIfOff attribute is checked.
 * @returns {boolean} True if the command executes, false if it is skipped because the endpoint is off.
 */
export function executesIfOff(
  request: Partial<Pick<LevelControl.StopRequest, 'optionsMask' | 'optionsOverride'>>,
  endpoint: MatterbridgeEndpoint,
  cluster: typeof LevelControl | typeof ColorControl,
): boolean {
  const executeIfOff = request.optionsMask?.executeIfOff
    ? request.optionsOverride?.executeIfOff
    : endpoint.hasClusterServer(cluster)
      ? endpoint.getAttribute(cluster, 'options')?.executeIfOff
      : undefined;
  return !!executeIfOff || !endpoint.hasClusterServer(OnOff) || endpoint.getAttribute(OnOff, 'onOff') !== false;
}

/**
 * Converts a LevelControl.step request to Home Assistant light.turn_on service attributes.
 *
 * @remarks
 * Matter 1.6.1 Application Cluster Specification § 1.6.4.1.2 & § 1.6.7.3.4:
 * Plain Step SHALL NOT affect OnOff and clamps CurrentLevel at minLevel. Because Home Assistant's
 * negative brightness_step turns a light off when brightness reaches 0, clamp downward steps that
 * reach minLevel to the bounded absolute brightness instead.
 *
 * @param {Record<string, any>} request - The LevelControl.StepRequest payload.
 * @param {MatterbridgeEndpoint} [endpoint] - The Matterbridge endpoint to read minLevel and currentLevel from.
 * @returns {{ brightness: number } | { brightness_step: number }} The Home Assistant service attributes.
 */
function convertLevelControlStep(request: Record<string, any>, endpoint?: MatterbridgeEndpoint): { brightness: number } | { brightness_step: number } {
  if (request.stepMode === LevelControl.StepMode.Down && endpoint) {
    const minLevel = endpoint.getAttribute(LevelControl, 'minLevel') ?? 1;
    const currentLevel = endpoint.getAttribute(LevelControl, 'currentLevel') ?? minLevel;
    if (currentLevel - request.stepSize <= minLevel) {
      return { brightness: Math.max(1, Math.round((minLevel / 254) * 255)) };
    }
  }
  return { brightness_step: (request.stepMode === LevelControl.StepMode.Down ? -1 : 1) * Math.min(255, Math.round((request.stepSize / 254) * 255)) };
}

/**
 * Update Home Assistant state to Matterbridge device states
 *
 * @remarks
 * clusterId: undefined skip the state update
 */
// oxfmt-ignore
export const hassUpdateStateConverter: { domain: string; state: string; clusterId: ClusterId | undefined; attribute: string; value: any }[] = [
    { domain: 'switch', state: 'on', clusterId: OnOff.id, attribute: 'onOff', value: true },
    { domain: 'switch', state: 'off', clusterId: OnOff.id, attribute: 'onOff', value: false },

    { domain: 'light', state: 'on', clusterId: OnOff.id, attribute: 'onOff', value: true },
    { domain: 'light', state: 'off', clusterId: OnOff.id, attribute: 'onOff', value: false },

    { domain: 'lock', state: 'locked', clusterId: DoorLock.id, attribute: 'lockState', value: DoorLock.LockState.Locked },
    { domain: 'lock', state: 'locking', clusterId: DoorLock.id, attribute: 'lockState', value: DoorLock.LockState.NotFullyLocked },
    { domain: 'lock', state: 'unlocking', clusterId: DoorLock.id, attribute: 'lockState', value: DoorLock.LockState.NotFullyLocked },
    { domain: 'lock', state: 'unlocked', clusterId: DoorLock.id, attribute: 'lockState', value: DoorLock.LockState.Unlocked },

    { domain: 'fan', state: 'on', clusterId: FanControl.id, attribute: 'fanMode', value: FanControl.FanMode.High },
    { domain: 'fan', state: 'off', clusterId: FanControl.id, attribute: 'fanMode', value: FanControl.FanMode.Off },

    { domain: 'cover', state: 'opening', clusterId: WindowCovering.id, attribute: 'operationalStatus', value: { global: WindowCovering.MovementStatus.Opening, lift: WindowCovering.MovementStatus.Opening, tilt: 0 } },
    { domain: 'cover', state: 'open', clusterId: WindowCovering.id, attribute: 'operationalStatus', value: { global: WindowCovering.MovementStatus.Stopped, lift: WindowCovering.MovementStatus.Stopped, tilt: 0 } },
    { domain: 'cover', state: 'closed', clusterId: WindowCovering.id, attribute: 'operationalStatus', value: { global: WindowCovering.MovementStatus.Stopped, lift: WindowCovering.MovementStatus.Stopped, tilt: 0 } },
    { domain: 'cover', state: 'closing', clusterId: WindowCovering.id, attribute: 'operationalStatus', value: { global: WindowCovering.MovementStatus.Closing, lift: WindowCovering.MovementStatus.Closing, tilt: 0 } },

    { domain: 'climate', state: 'off', clusterId: Thermostat.id, attribute: 'systemMode', value: Thermostat.SystemMode.Off },
    { domain: 'climate', state: 'heat', clusterId: Thermostat.id, attribute: 'systemMode', value: Thermostat.SystemMode.Heat },
    { domain: 'climate', state: 'cool', clusterId: Thermostat.id, attribute: 'systemMode', value: Thermostat.SystemMode.Cool },
    { domain: 'climate', state: 'heat_cool', clusterId: Thermostat.id, attribute: 'systemMode', value: Thermostat.SystemMode.Auto },
    { domain: 'climate', state: 'auto', clusterId: undefined, attribute: '', value: null }, // 'auto' depends on the endpoint features: it's handled in updateHandler with convertHAClimateAutoToMatter()

    { domain: 'valve', state: 'opening', clusterId: ValveConfigurationAndControl.id, attribute: 'currentState', value: ValveConfigurationAndControl.ValveState.Transitioning },
    { domain: 'valve', state: 'open', clusterId: ValveConfigurationAndControl.id, attribute: 'currentState', value: ValveConfigurationAndControl.ValveState.Open },
    { domain: 'valve', state: 'closing', clusterId: ValveConfigurationAndControl.id, attribute: 'currentState', value: ValveConfigurationAndControl.ValveState.Transitioning },
    { domain: 'valve', state: 'closed', clusterId: ValveConfigurationAndControl.id, attribute: 'currentState', value: ValveConfigurationAndControl.ValveState.Closed },

    // The implementation has RvcRunMode currentMode 1 = Idle 2 = Cleaning
    { domain: 'vacuum', state: 'idle', clusterId: RvcRunMode.id, attribute: 'currentMode', value: 1 },
    { domain: 'vacuum', state: 'idle', clusterId: RvcOperationalState.id, attribute: 'operationalState', value: RvcOperationalState.OperationalState.Stopped },
    { domain: 'vacuum', state: 'paused', clusterId: RvcRunMode.id, attribute: 'currentMode', value: 1 },
    { domain: 'vacuum', state: 'paused', clusterId: RvcOperationalState.id, attribute: 'operationalState', value: RvcOperationalState.OperationalState.Paused },
    { domain: 'vacuum', state: 'docked', clusterId: RvcRunMode.id, attribute: 'currentMode', value: 1 },
    { domain: 'vacuum', state: 'docked', clusterId: RvcOperationalState.id, attribute: 'operationalState', value: RvcOperationalState.OperationalState.Docked },
    { domain: 'vacuum', state: 'returning', clusterId: RvcRunMode.id, attribute: 'currentMode', value: 1 },
    { domain: 'vacuum', state: 'returning', clusterId: RvcOperationalState.id, attribute: 'operationalState', value: RvcOperationalState.OperationalState.SeekingCharger },
    { domain: 'vacuum', state: 'cleaning', clusterId: RvcRunMode.id, attribute: 'currentMode', value: 2 },
    { domain: 'vacuum', state: 'cleaning', clusterId: RvcOperationalState.id, attribute: 'operationalState', value: RvcOperationalState.OperationalState.Running },

    { domain: 'input_boolean', state: 'on', clusterId: OnOff.id, attribute: 'onOff', value: true },
    { domain: 'input_boolean', state: 'off', clusterId: OnOff.id, attribute: 'onOff', value: false },

    { domain: 'binary_sensor', state: 'on', clusterId: BooleanState.id, attribute: 'stateValue', value: true },
    { domain: 'binary_sensor', state: 'off', clusterId: BooleanState.id, attribute: 'stateValue', value: false },

    { domain: 'remote', state: 'on', clusterId: OnOff.id, attribute: 'onOff', value: true },
    { domain: 'remote', state: 'off', clusterId: OnOff.id, attribute: 'onOff', value: false },

    { domain: 'media_player', state: 'on', clusterId: OnOff.id, attribute: 'onOff', value: true },
    { domain: 'media_player', state: 'off', clusterId: OnOff.id, attribute: 'onOff', value: false },
    { domain: 'media_player', state: 'playing', clusterId: MediaPlayback.id, attribute: 'currentState', value: MediaPlayback.PlaybackState.Playing },
    { domain: 'media_player', state: 'paused', clusterId: MediaPlayback.id, attribute: 'currentState', value: MediaPlayback.PlaybackState.Paused },
    { domain: 'media_player', state: 'idle', clusterId: MediaPlayback.id, attribute: 'currentState', value: MediaPlayback.PlaybackState.NotPlaying },
    { domain: 'media_player', state: 'standby', clusterId: MediaPlayback.id, attribute: 'currentState', value: MediaPlayback.PlaybackState.NotPlaying },
    { domain: 'media_player', state: 'buffering', clusterId: MediaPlayback.id, attribute: 'currentState', value: MediaPlayback.PlaybackState.Buffering },
    { domain: 'media_player', state: 'on', clusterId: MediaPlayback.id, attribute: 'currentState', value: MediaPlayback.PlaybackState.Playing },
    { domain: 'media_player', state: 'off', clusterId: MediaPlayback.id, attribute: 'currentState', value: MediaPlayback.PlaybackState.NotPlaying },
  ];

/**
 * Update Home Assistant attributes to Matterbridge device attributes
 *
 * @remarks
 * when the converter returns null the attribute update is skipped
 */
// oxfmt-ignore
export const hassUpdateAttributeConverter: { domain: string; with: string; clusterId: ClusterId; attribute: string; converter: (value: any, state: HassState) => any }[] = [
    { domain: 'light', with: 'brightness', clusterId: LevelControl.id, attribute: 'currentLevel', converter: (value: number) => (isValidNumber(value, 1, 255) ? Math.round(value / 255 * 254) : null) },
    { domain: 'light', with: 'color_mode', clusterId: ColorControl.id, attribute: 'colorMode', converter: (value: string): ColorControl.ColorMode | null => {
        if( isValidString(value, 2, 10) ) {
          if (value === 'hs' || value === 'rgb') return ColorControl.ColorMode.CurrentHueAndCurrentSaturation;
          else if (value === 'xy') return ColorControl.ColorMode.CurrentXAndCurrentY;
          else if (value === 'color_temp') return ColorControl.ColorMode.ColorTemperatureMireds;
          else return null;
        } else {
          return null;
        }
      }
    },
    { domain: 'light', with: 'color_temp_kelvin', clusterId: ColorControl.id, attribute: 'colorTemperatureMireds', converter: (value: number, state: HassState) => ( isValidNumber(value, 0, 65279) && state.attributes['color_mode'] === ColorMode.COLOR_TEMP ? kelvinToMireds(value, 'floor') : null ) },
    { domain: 'light', with: 'hs_color', clusterId: ColorControl.id, attribute: 'currentHue', converter: (value: number[], state: HassState) => ( isValidArray(value, 2, 2) && isValidNumber(value[0], 0, 360) && (state.attributes['color_mode'] === ColorMode.HS || state.attributes['color_mode'] === ColorMode.RGB) ? Math.round(value[0] / 360 * 254) : null ) },
    { domain: 'light', with: 'hs_color', clusterId: ColorControl.id, attribute: 'currentSaturation', converter: (value: number[], state: HassState) => ( isValidArray(value, 2, 2) && isValidNumber(value[1], 0, 100) && (state.attributes['color_mode'] === ColorMode.HS || state.attributes['color_mode'] === ColorMode.RGB) ? Math.round(value[1] / 100 * 254) : null ) },
    { domain: 'light', with: 'xy_color', clusterId: ColorControl.id, attribute: 'currentX', converter: (value: number[], state: HassState) => ( isValidArray(value, 2, 2) && isValidNumber(value[0], 0, 1) && state.attributes['color_mode'] === ColorMode.XY ? convertHAXYToMatter([value[0], value[1]]).currentX : null ) },
    { domain: 'light', with: 'xy_color', clusterId: ColorControl.id, attribute: 'currentY', converter: (value: number[], state: HassState) => ( isValidArray(value, 2, 2) && isValidNumber(value[1], 0, 1) && state.attributes['color_mode'] === ColorMode.XY ? convertHAXYToMatter([value[0], value[1]]).currentY : null ) },

    { domain: 'fan', with: 'percentage', clusterId: FanControl.id, attribute: 'percentCurrent', converter: (value: number) => (isValidNumber(value, 1, 100) ? Math.round(value) : null) },
    { domain: 'fan', with: 'preset_mode', clusterId: FanControl.id, attribute: 'fanMode', converter: (value: string): FanControl.FanMode | null => {
      if( isValidString(value, 3, 6) ) {
        if (value === 'low') return FanControl.FanMode.Low;
        else if (value === 'medium') return FanControl.FanMode.Medium;
        else if (value === 'high') return FanControl.FanMode.High;
        else if (value === 'auto') return FanControl.FanMode.Auto;
        else return null;
      } else {
        return null;
      }
    } },
    { domain: 'fan', with: 'direction', clusterId: FanControl.id, attribute: 'airflowDirection', converter: (value: 'forward' | 'reverse') => (isValidString(value, 7, 7) ? value === 'forward' ? FanControl.AirflowDirection.Forward : FanControl.AirflowDirection.Reverse : null) },
    // oxlint-disable-next-line typescript/no-unnecessary-boolean-literal-compare
    { domain: 'fan', with: 'oscillating', clusterId: FanControl.id, attribute: 'rockSetting', converter: (value: boolean) => (isValidBoolean(value) ? value === true ? { rockLeftRight: false, rockUpDown: false, rockRound: true } : { rockLeftRight: false, rockUpDown: false, rockRound: false } : null) },

    // Matter WindowCovering lift and tilt: 0 = fully open 10000 = fully closed
    // Hass cover current_position and current_tilt_position: 0 = fully closed 100 = fully open
    { domain: 'cover', with: 'current_position', clusterId: WindowCovering.id, attribute: 'currentPositionLiftPercent100ths', converter: (value: number) => (isValidNumber(value, 0, 100) ? Math.round(10000 - value * 100) : null) },
    { domain: 'cover', with: 'current_position', clusterId: WindowCovering.id, attribute: 'targetPositionLiftPercent100ths', converter: (value: number) => (isValidNumber(value, 0, 100) ? Math.round(10000 - value * 100) : null) },
    { domain: 'cover', with: 'current_tilt_position', clusterId: WindowCovering.id, attribute: 'currentPositionTiltPercent100ths', converter: (value: number) => (isValidNumber(value, 0, 100) ? Math.round(10000 - value * 100) : null) },
    { domain: 'cover', with: 'current_tilt_position', clusterId: WindowCovering.id, attribute: 'targetPositionTiltPercent100ths', converter: (value: number) => (isValidNumber(value, 0, 100) ? Math.round(10000 - value * 100) : null) },

    { domain: 'climate', with: 'temperature',         clusterId: Thermostat.id, attribute: 'occupiedHeatingSetpoint', converter: (value: number, state: HassState) => (isValidNumber(value) && (state.state === HVACMode.HEAT || (state.state === HVACMode.AUTO && state.attributes?.hvac_modes?.includes(HVACMode.HEAT))) ? Math.round(temp(value, HomeAssistant.hassConfig?.unit_system?.temperature) * 100) : null) },
    { domain: 'climate', with: 'temperature',         clusterId: Thermostat.id, attribute: 'occupiedCoolingSetpoint', converter: (value: number, state: HassState) => (isValidNumber(value) && (state.state === HVACMode.COOL || (state.state === HVACMode.AUTO && state.attributes?.hvac_modes?.includes(HVACMode.COOL))) ? Math.round(temp(value, HomeAssistant.hassConfig?.unit_system?.temperature) * 100) : null) },
    { domain: 'climate', with: 'target_temp_high',    clusterId: Thermostat.id, attribute: 'occupiedCoolingSetpoint', converter: (value: number, state: HassState) => (isValidNumber(value) && (state.attributes?.hvac_modes?.includes(HVACMode.HEAT_COOL) || state.attributes?.hvac_modes?.includes(HVACMode.COOL)) ? Math.round(temp(value, HomeAssistant.hassConfig?.unit_system?.temperature) * 100) : null) },
    { domain: 'climate', with: 'target_temp_low',     clusterId: Thermostat.id, attribute: 'occupiedHeatingSetpoint', converter: (value: number, state: HassState) => (isValidNumber(value) && (state.attributes?.hvac_modes?.includes(HVACMode.HEAT_COOL) || state.attributes?.hvac_modes?.includes(HVACMode.HEAT)) ? Math.round(temp(value, HomeAssistant.hassConfig?.unit_system?.temperature) * 100) : null) },
    { domain: 'climate', with: 'current_temperature', clusterId: Thermostat.id, attribute: 'localTemperature', converter: (value: number) => (isValidNumber(value) ? Math.round(temp(value, HomeAssistant.hassConfig?.unit_system?.temperature) * 100) : null) },

    { domain: 'valve', with: 'current_position', clusterId: ValveConfigurationAndControl.id, attribute: 'currentLevel', converter: (value: number) => (isValidNumber(value, 0, 100) ? Math.round(value) : null) },
  ];

/**
 * Convert Home Assistant domains (with attributes) to Matterbridge device types and clusterIds.
 * If the device type is null, no device type will be added. It will use hassDomainSensorsConverter and hassDomainBinarySensorsConverter to determine the device type and clusterId.
 */
// oxfmt-ignore
export const hassDomainConverter: { domain: string; withAttribute?: string; deviceType: DeviceTypeDefinition | null; clusterId: ClusterId | null }[] = [
    { domain: 'switch',                                 deviceType: onOffPlugInUnit,        clusterId: OnOff.id },
    { domain: 'light',                                  deviceType: onOffLight,             clusterId: OnOff.id },
    { domain: 'light',    withAttribute: 'brightness',  deviceType: dimmableLight,          clusterId: LevelControl.id },
    { domain: 'light',    withAttribute: 'color_temp_kelvin',  deviceType: colorTemperatureLight,  clusterId: ColorControl.id },
    { domain: 'light',    withAttribute: 'hs_color',    deviceType: extendedColorLight,     clusterId: ColorControl.id },
    { domain: 'light',    withAttribute: 'rgb_color',   deviceType: extendedColorLight,     clusterId: ColorControl.id },
    { domain: 'light',    withAttribute: 'xy_color',    deviceType: extendedColorLight,     clusterId: ColorControl.id },
    { domain: 'lock',                                   deviceType: doorLock,               clusterId: DoorLock.id },
    { domain: 'fan',                                    deviceType: fan,                    clusterId: FanControl.id },
    { domain: 'cover',                                  deviceType: windowCovering,         clusterId: WindowCovering.id },
    { domain: 'climate',                                deviceType: thermostat,             clusterId: Thermostat.id },
    { domain: 'valve',                                  deviceType: waterValve,             clusterId: ValveConfigurationAndControl.id },
    { domain: 'vacuum',                                 deviceType: roboticVacuumCleaner,   clusterId: RvcRunMode.id },
    { domain: 'vacuum',                                 deviceType: roboticVacuumCleaner,   clusterId: RvcOperationalState.id },
    { domain: 'remote',                                 deviceType: onOffPlugInUnit,        clusterId: OnOff.id },
    { domain: 'input_select',                           deviceType: modeSelect,             clusterId: ModeSelect.id },
    { domain: 'select',                                 deviceType: modeSelect,             clusterId: ModeSelect.id },
    { domain: 'media_player',                           deviceType: basicVideoPlayer,       clusterId: MediaPlayback.id },
    { domain: 'sensor',                                 deviceType: null,                   clusterId: null },
    { domain: 'binary_sensor',                          deviceType: null,                   clusterId: null },
  ];

/** Convert Home Assistant sensor domains attributes to Matterbridge device types and clusterIds */
// oxfmt-ignore
export const hassDomainSensorsConverter: { domain: string; withStateClass: string; withDeviceClass: string; endpoint?: string; deviceType: DeviceTypeDefinition; clusterId: ClusterId; attribute: string; converter: (value: number | string, unit?: string) => any }[] = [
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'battery',               endpoint: '',             deviceType: powerSource,        clusterId: PowerSource.id,                  attribute: 'batPercentRemaining', converter: (value) => (isValidNumber(value, 0, 100) ? Math.round((value) * 2) : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'voltage',               endpoint: '',             deviceType: powerSource,        clusterId: PowerSource.id,                  attribute: 'batVoltage',      converter: (value, unit) => (isValidNumber(value, 0, 100000) ? Math.round(value * (unit === 'V' ? 1000 : 1)) : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'temperature',                                     deviceType: temperatureSensor,  clusterId: TemperatureMeasurement.id,       attribute: 'measuredValue',   converter: (value, unit) => (isValidNumber(value, unit==='°F'?-148:-100, unit==='°F'?212:100) ? Math.round(temp(value, unit) * 100) : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'humidity',                                        deviceType: humiditySensor,     clusterId: RelativeHumidityMeasurement.id,  attribute: 'measuredValue',   converter: (value) => (isValidNumber(value, 0, 100) ? Math.round((value) * 100) : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'pressure',                                        deviceType: pressureSensor,     clusterId: PressureMeasurement.id,          attribute: 'measuredValue',   converter: (value, unit) => (isValidNumber(value, 1) ? pressure(value, unit) : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'atmospheric_pressure',                            deviceType: pressureSensor,     clusterId: PressureMeasurement.id,          attribute: 'measuredValue',   converter: (value, unit) => (isValidNumber(value, 1) ? pressure(value, unit) : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'illuminance',                                     deviceType: lightSensor,        clusterId: IlluminanceMeasurement.id,       attribute: 'measuredValue',   converter: (value) => (isValidNumber(value) ? Math.round(Math.max(Math.min(10000 * Math.log10(value), 0xfffe), 0)) : null) },
    { domain: 'sensor',     withStateClass: 'total_increasing', withDeviceClass: 'energy',            endpoint: 'PowerEnergy',  deviceType: electricalSensor,   clusterId: ElectricalEnergyMeasurement.id,  attribute: 'cumulativeEnergyImported', converter: (value, unit) => (isValidNumber(value) && unit === 'kWh' ? { energy: value *1000000 }: null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'power',                 endpoint: 'PowerEnergy',  deviceType: electricalSensor,   clusterId: ElectricalPowerMeasurement.id,   attribute: 'activePower',     converter: (value, unit) => (isValidNumber(value) && unit === 'W' ? (value) * 1000: null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'current',               endpoint: 'PowerEnergy',  deviceType: electricalSensor,   clusterId: ElectricalPowerMeasurement.id,   attribute: 'activeCurrent',   converter: (value, unit) => (isValidNumber(value) && unit === 'A' ? (value) * 1000: null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'voltage',               endpoint: 'PowerEnergy',  deviceType: electricalSensor,   clusterId: ElectricalPowerMeasurement.id,   attribute: 'voltage',         converter: (value, unit) => (isValidNumber(value) && unit === 'V' ? (value) * 1000: null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'aqi',                   endpoint: 'AirQuality',   deviceType: airQualitySensor,   clusterId: AirQuality.id,                   attribute: 'airQuality',      converter: (value, unit) => aqi(value, unit) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'volatile_organic_compounds', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: TotalVolatileOrganicCompoundsConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'volatile_organic_compounds_parts', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: TotalVolatileOrganicCompoundsConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'carbon_dioxide', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: CarbonDioxideConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'carbon_monoxide', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: CarbonMonoxideConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'nitrogen_dioxide', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: NitrogenDioxideConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'ozone', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: OzoneConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'formaldehyde', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: FormaldehydeConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'radon', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: RadonConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'pm1', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: Pm1ConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'pm25', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: Pm25ConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'pm2_5', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: Pm25ConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'pm2.5', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: Pm25ConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
    { domain: 'sensor',     withStateClass: 'measurement',  withDeviceClass: 'pm10', endpoint: 'AirQuality', deviceType: airQualitySensor, clusterId: Pm10ConcentrationMeasurement.id, attribute: 'measuredValue', converter: (value, _unit) => (isValidNumber(value, 0) ? value : null) },
  ];

/** Convert Home Assistant binary_sensor domains attributes to Matterbridge device types and clusterIds. A null conversion skips the attribute update. */
// oxfmt-ignore
export const hassDomainBinarySensorsConverter: { domain: string; withDeviceClass: string; endpoint?: string; deviceType: DeviceTypeDefinition; clusterId: ClusterId; attribute: string; converter: (value: string) => any }[] = [
    { domain: 'binary_sensor',    withDeviceClass: 'battery',         endpoint: '',             deviceType: powerSource,          clusterId: PowerSource.id,        attribute: 'batChargeLevel',  converter: (value: string) => (value === 'off' ? 0 : 2) },
    { domain: 'binary_sensor',    withDeviceClass: 'battery_charging', endpoint: '',            deviceType: powerSource,          clusterId: PowerSource.id,        attribute: 'batChargeState',  converter: (value: string) => (value === 'on' ? PowerSource.BatChargeState.IsCharging : value === 'off' ? PowerSource.BatChargeState.IsNotCharging : PowerSource.BatChargeState.Unknown) },
    { domain: 'binary_sensor',    withDeviceClass: 'window',                                    deviceType: contactSensor,        clusterId: BooleanState.id,       attribute: 'stateValue',      converter: (value) => (value !== 'on') },
    { domain: 'binary_sensor',    withDeviceClass: 'door',                                      deviceType: contactSensor,        clusterId: BooleanState.id,       attribute: 'stateValue',      converter: (value) => (value !== 'on') },
    { domain: 'binary_sensor',    withDeviceClass: 'garage_door',                               deviceType: contactSensor,        clusterId: BooleanState.id,       attribute: 'stateValue',      converter: (value) => (value !== 'on') },
    { domain: 'binary_sensor',    withDeviceClass: 'vibration',                                 deviceType: contactSensor,        clusterId: BooleanState.id,       attribute: 'stateValue',      converter: (value) => (value !== 'on') },
    { domain: 'binary_sensor',    withDeviceClass: 'cold',                                      deviceType: waterFreezeDetector,  clusterId: BooleanState.id,       attribute: 'stateValue',      converter: (value) => (value === 'on') },
    { domain: 'binary_sensor',    withDeviceClass: 'moisture',                                  deviceType: waterLeakDetector,    clusterId: BooleanState.id,       attribute: 'stateValue',      converter: (value) => (value === 'on') },
    { domain: 'binary_sensor',    withDeviceClass: 'occupancy',                                 deviceType: occupancySensor,      clusterId: OccupancySensing.id,   attribute: 'occupancy',       converter: (value) => ({ occupied: value === 'on' }) },
    { domain: 'binary_sensor',    withDeviceClass: 'motion',                                    deviceType: occupancySensor,      clusterId: OccupancySensing.id,   attribute: 'occupancy',       converter: (value) => ({ occupied: value === 'on' }) },
    { domain: 'binary_sensor',    withDeviceClass: 'presence',                                  deviceType: occupancySensor,      clusterId: OccupancySensing.id,   attribute: 'occupancy',       converter: (value) => ({ occupied: value === 'on' }) },
    { domain: 'binary_sensor',    withDeviceClass: 'smoke',                                     deviceType: smokeCoAlarm,         clusterId: SmokeCoAlarm.id,       attribute: 'smokeState',      converter: (value) => (value === 'on' ? SmokeCoAlarm.AlarmState.Critical : value === 'off' ? SmokeCoAlarm.AlarmState.Normal : null) },
    { domain: 'binary_sensor',    withDeviceClass: 'carbon_monoxide',                           deviceType: smokeCoAlarm,         clusterId: SmokeCoAlarm.id,       attribute: 'coState',         converter: (value) => (value === 'on' ? SmokeCoAlarm.AlarmState.Critical : value === 'off' ? SmokeCoAlarm.AlarmState.Normal : null) },
  ];

/** Convert Home Assistant event types to Matterbridge event types */
// oxfmt-ignore
export const hassDomainEventConverter: { hassEventType: string; matterbridgeEventType: 'Single' | 'Double' | 'Long' | 'Press' | 'Release'; }[] = [
    { hassEventType: 'single',            matterbridgeEventType: 'Single' },
    { hassEventType: 'single_push',       matterbridgeEventType: 'Single' },
    { hassEventType: 'press',             matterbridgeEventType: 'Single' },
    { hassEventType: 'initial_press',     matterbridgeEventType: 'Single' },
    { hassEventType: 'multi_press_1',     matterbridgeEventType: 'Single' },
    { hassEventType: 'double',            matterbridgeEventType: 'Double' },
    { hassEventType: 'double_press',      matterbridgeEventType: 'Double' },
    { hassEventType: 'double_push',       matterbridgeEventType: 'Double' },
    { hassEventType: 'multi_press_2',     matterbridgeEventType: 'Double' },
    { hassEventType: 'long',              matterbridgeEventType: 'Long' },
    { hassEventType: 'long_push',         matterbridgeEventType: 'Long' },
    { hassEventType: 'long_press',        matterbridgeEventType: 'Long' },
    { hassEventType: 'hold_press',        matterbridgeEventType: 'Long' },
  ];

/** Convert Home Assistant domains services to Matterbridge commands for device types */
// oxfmt-ignore
export const hassCommandConverter: { command: CommandHandlers; domain: string; service: string | ((request: Record<string, any>, endpoint: MatterbridgeEndpoint | undefined, attributes: Record<string, any>, state?: HassState) => string | undefined); converter?: (request: Record<string, any>, endpoint: MatterbridgeEndpoint | undefined, attributes: Record<string, any>, state?: HassState) => any }[] = [
    { command: 'on',                      domain: 'switch', service: 'turn_on' },
    { command: 'off',                     domain: 'switch', service: 'turn_off' },
    { command: 'toggle',                  domain: 'switch', service: 'toggle' },

    { command: 'on',                      domain: 'light', service: 'turn_on' },
    { command: 'off',                     domain: 'light', service: 'turn_off' },
    { command: 'toggle',                  domain: 'light', service: 'toggle' },
    { command: 'moveToLevel',             domain: 'light', service: 'turn_on', converter: (request): { brightness: number } => { return { brightness: Math.round(request.level / 254 * 255) } } },
    { command: 'moveToLevelWithOnOff',    domain: 'light', service: 'turn_on', converter: (request): { brightness: number } => { return { brightness: Math.round(request.level / 254 * 255) } } },
    { command: 'LevelControl.step',          domain: 'light', service: 'turn_on', converter: (request, endpoint): { brightness: number } | { brightness_step: number } => { return convertLevelControlStep(request, endpoint) } },
    { command: 'LevelControl.stepWithOnOff', domain: 'light', service: 'turn_on', converter: (request): { brightness_step: number } => { return { brightness_step: (request.stepMode === LevelControl.StepMode.Down ? -1 : 1) * Math.min(255, Math.round(request.stepSize / 254 * 255)) } } },
    { command: 'moveToColorTemperature',  domain: 'light', service: 'turn_on', converter: (request, _endpoint, attributes, state): { color_temp_kelvin: number } => { return { color_temp_kelvin: state?.attributes?.min_color_temp_kelvin && state.attributes.max_color_temp_kelvin ? clamp(miredsToKelvin(request.colorTemperatureMireds, 'floor'), state.attributes.min_color_temp_kelvin, state.attributes.max_color_temp_kelvin) : miredsToKelvin(request.colorTemperatureMireds, 'floor') } } },
    { command: 'moveToColor',             domain: 'light', service: 'turn_on', converter: (request): { xy_color: [number, number] } => { return { xy_color: convertMatterXYToHA(request.colorX, request.colorY) } } },
    { command: 'moveToHue',               domain: 'light', service: 'turn_on', converter: (request, _endpoint, attributes): { hs_color: [number, number] } => { return { hs_color: [Math.round(request.hue / 254 * 360), Math.round(attributes.currentSaturation.value / 254 * 100)] } } },
    { command: 'moveToSaturation',        domain: 'light', service: 'turn_on', converter: (request, _endpoint, attributes): { hs_color: [number, number] } => { return { hs_color: [Math.round(attributes.currentHue.value / 254 * 360), Math.round(request.saturation / 254 * 100)] } } },
    { command: 'moveToHueAndSaturation',  domain: 'light', service: 'turn_on', converter: (request): { hs_color: [number, number] } => { return { hs_color: [Math.round(request.hue / 254 * 360), Math.round(request.saturation / 254 * 100)] } } },

    { command: 'lockDoor',                domain: 'lock', service: 'lock' },
    { command: 'unlockDoor',              domain: 'lock', service: 'unlock' },

    { command: 'upOrOpen',                domain: 'cover', service: 'open_cover' },
    { command: 'downOrClose',             domain: 'cover', service: 'close_cover' },
    { command: 'stopMotion',              domain: 'cover', service: 'stop_cover' },
    { command: 'goToLiftPercentage',      domain: 'cover', service: 'set_cover_position', converter: (request): { position: number } => { return { position: Math.round(100 - request.liftPercent100thsValue / 100) } } },
    { command: 'goToTiltPercentage',      domain: 'cover', service: 'set_cover_tilt_position', converter: (request): { tilt_position: number } => { return { tilt_position: Math.round(100 - request.tiltPercent100thsValue / 100) } } },

    { command: 'open',                    domain: 'valve', service: 'set_valve_position', converter: (request): { position: number } => { return { position: Math.round(request.targetLevel) } } },
    { command: 'close',                   domain: 'valve', service: 'close_valve' },

    { command: 'pause',                   domain: 'vacuum', service: (_request, _endpoint, _attributes, state) => getVacuumPauseService(state) },
    { command: 'resume',                  domain: 'vacuum', service: 'start' },
    { command: 'goHome',                  domain: 'vacuum', service: (_request, _endpoint, _attributes, state) => supportsEntityFeature(state, VacuumEntityFeature.RETURN_HOME) ? 'return_to_base' : undefined },
    { command: 'changeToMode',            domain: 'vacuum', service: (request, _endpoint, attributes, state) => request.newMode === attributes.currentMode ? undefined : request.newMode === 1 ? getVacuumIdleService(state) : request.newMode === 2 ? 'start' : undefined },

    { command: 'on',                      domain: 'remote', service: 'turn_on' },
    { command: 'off',                     domain: 'remote', service: 'turn_off' },

    { command: 'changeToMode',            domain: 'input_select', service: 'select_option', converter: (request, _endpoint, attributes, state): { option: string } | undefined => { return getSelectOptionFromMode(request, state) } },
    { command: 'changeToMode',            domain: 'select', service: 'select_option', converter: (request, _endpoint, attributes, state): { option: string } | undefined => { return getSelectOptionFromMode(request, state) }  },

    { command: 'on',                      domain: 'media_player', service: 'turn_on' },
    { command: 'off',                     domain: 'media_player', service: 'turn_off' },
    { command: 'play',                    domain: 'media_player', service: 'media_play' },
    { command: 'pause',                   domain: 'media_player', service: 'media_pause' },
    { command: 'stop',                    domain: 'media_player', service: 'media_stop' },
    { command: 'previous',                domain: 'media_player', service: 'media_previous_track' },
    { command: 'next',                    domain: 'media_player', service: 'media_next_track' },
  ];

/**
 * Convert Home Assistant domains services and attributes to Matterbridge subscribed cluster / attributes.
 * Returning null will send turn_off service to Home Assistant instead of turn_on with attributes.
 */
// oxfmt-ignore
export const hassSubscribeConverter: { domain: string; service: string; with: string; clusterId: ClusterId; attribute: string; converter?: (value: number) => any }[] = [
    { domain: 'fan',      service: 'turn_on',         with: 'preset_mode',  clusterId: FanControl.id,  attribute: 'fanMode', converter: (value: FanControl.FanMode): 'low' | 'medium' | 'high' | 'auto' | null => {

      // oxlint-disable-next-line typescript/no-deprecated
      if( isValidNumber(value, FanControl.FanMode.Low, FanControl.FanMode.Smart) ) {
        if (value === FanControl.FanMode.Low) return 'low';
        else if (value === FanControl.FanMode.Medium) return 'medium';
        else if (value === FanControl.FanMode.High) return 'high';
        else return 'auto'; // For FanControl.FanMode.Auto, FanControl.FanMode.Smart, FanControl.FanMode.On
      } else {
        return null;
      }
    }},
    { domain: 'fan',      service: 'turn_on',         with: 'percentage',  clusterId: FanControl.id,  attribute: 'percentSetting', converter: (value: number): number | null => { return value === 0 ? null : value; } },
    { domain: 'fan',      service: 'set_direction',   with: 'direction',   clusterId: FanControl.id,  attribute: 'airflowDirection', converter: (value: any): 'forward' | 'reverse' => { return value === FanControl.AirflowDirection.Forward ? 'forward' : 'reverse' } },
    { domain: 'fan',      service: 'oscillate',       with: 'oscillating', clusterId: FanControl.id,  attribute: 'rockSetting', converter: (value: any): boolean => { return value.rockRound === true } },

    { domain: 'climate',  service: 'set_hvac_mode',   with: 'hvac_mode',   clusterId: Thermostat.id,  attribute: 'systemMode', converter: (value): 'heat_cool' | 'cool' | 'heat' | null => {
      if( isValidNumber(value, Thermostat.SystemMode.Off, Thermostat.SystemMode.Heat) ) {
        if (value === Thermostat.SystemMode.Auto) return 'heat_cool';
        else if (value === Thermostat.SystemMode.Cool) return 'cool';
        else if (value === Thermostat.SystemMode.Heat) return 'heat';
        else return null; // Thermostat.SystemMode 2 doesn't exist
      } else {
        return null;
      }
    }},
    { domain: 'climate',  service: 'set_temperature', with: 'temperature',  clusterId: Thermostat.id,  attribute: 'occupiedHeatingSetpoint', converter: (value): number => { return tempToFahrenheit(value / 100) } },
    { domain: 'climate',  service: 'set_temperature', with: 'temperature',  clusterId: Thermostat.id,  attribute: 'occupiedCoolingSetpoint', converter: (value): number => { return tempToFahrenheit(value / 100) } },
  ];
