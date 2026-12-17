/**
 * @file src/haTypes.ts
 * @description This file contains the Home Assistant types, interfaces, enums, and constants.
 * @author Luca Liguori
 * @created 2026-11-28
 * @version 1.0.0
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

export type DeviceId = string;
export type EntityId = string;

/**
 * Interface representing a Home Assistant device.
 */
// oxfmt-ignore
export interface HassDevice {
  id: DeviceId;                                           // Unique ID of the device (e.g., "14231f5b82717f1d9e2f71d354120331")
  area_id: string | null;                                 // Area ID this device belongs to
  configuration_url: string | null;                       // URL for device configuration
  config_entries: string[];                               // List of config entry IDs
  config_entries_subentries: Record<string, unknown[]>;   // Map of config entry IDs to subentries
  connections: [string, string][];                        // Array of connection types and identifiers
  created_at: number;                                     // Timestamp of when the device was created
  disabled_by: string | null;                             // Whether the device is disabled and by whom (e.g., "user" or "integration")
  entry_type: string | null;                              // Type of entry (e.g., "service" or null)
  hw_version: string | null;                              // Hardware version
  identifiers: [string, string][];                        // Identifiers for the device
  labels: string[];                                       // Labels associated with the device
  manufacturer: string | null;                            // Manufacturer of the device (e.g., "Shelly")
  model: string | null;                                   // Model of the device (e.g., "Shelly 1")
  model_id: string | null;                                // Model ID of the device (e.g., "SNSW-001P16EU")
  modified_at: number;                                    // Timestamp of last modification
  name: string | null;                                    // Device name
  name_by_user: string | null;                            // Name set by the user
  primary_config_entry: string;                           // Primary config entry ID
  serial_number: string | null;                           // Serial number of the device
  sw_version: string | null;                              // Software version
  via_device_id: DeviceId | null;                         // Device ID of the parent device (if applicable)
}

/**
 * Interface representing a Home Assistant entity.
 */
// oxfmt-ignore
export interface HassEntity {
  id: string;                                                 // Unique ID of the entity (e.g., "368c6fd2f264aba2242e0658612c250e")
  entity_id: EntityId;                                        // Unique ID of the entity (e.g., "light.living_room")
  area_id: string | null;                                     // The area ID this entity belongs to
  categories: object;                                         // Categories of the entity
  config_entry_id: string | null;                             // The config entry this entity belongs to
  config_subentry_id: string | null;                          // The config subentry this entity belongs to
  created_at: number;                                         // Timestamp of when the entity was created or 0
  device_id: DeviceId | null;                                 // The ID of the device this entity is associated with (e.g., "14231f5b82717f1d9e2f71d354120331" or null)
  disabled_by: string | null;                                 // Whether the entity is disabled and by whom
  entity_category: string | null;                             // The category of the entity
  has_entity_name: boolean;                                   // Whether the entity has a name (name and original_name can be null even if true)
  hidden_by: string | null;                                   // Whether the entity is hidden and by whom
  icon: string | null;                                        // Optional icon associated with the entity
  labels: string[];                                           // Labels associated with the entity
  modified_at: number;                                        // Timestamp of last modification or 0
  name: string | null;                                        // Friendly name of the entity
  options: Record<string, HomeAssistantPrimitive> | null;     // Additional options for the entity
  original_name: string | null;                               // The original name of the entity (set by the integration)
  platform: string;                                           // Platform or integration the entity belongs to (e.g., "shelly")
  translation_key: string | null;                             // Translation key for the entity (used for localization)
  unique_id: string;                                          // Unique ID of the entity
}

/**
 * Interface representing a Home Assistant label.
 */
export interface HassLabel {
  label_id: string;
  color: string | null;
  created_at: number;
  description: string | null;
  icon: string | null;
  modified_at: number;
  name: string;
}

/**
 * Interface representing a Home Assistant area.
 */
export interface HassArea {
  aliases: string[];
  area_id: string;
  created_at: number; // timestamp
  floor_id: string | null;
  humidity_entity_id: string | null;
  icon: string | null;
  labels: string[];
  modified_at: number; // timestamp
  name: string;
  picture: string | null;
  temperature_entity_id: string | null;
}

/**
 * Interface representing the context of a Home Assistant event.
 */
export interface HassContext {
  id: string;
  parent_id: string | null;
  user_id: string | null;
}

/**
 * Interface representing the state of a Home Assistant entity.
 */
export interface HassState {
  entity_id: EntityId; // Unique ID of the entity (e.g., "light.living_room")
  state: string;
  last_changed: string;
  last_reported: string;
  last_updated: string;
  attributes: HassStateAttributes &
    HassStateSelectAttributes &
    HassStateMediaPlayerAttributes &
    HassStateLightAttributes &
    HassStateClimateAttributes &
    HassStateFanAttributes &
    HassStateValveAttributes &
    HassStateCoverAttributes &
    HassStateVacuumAttributes &
    HassStateEventAttributes;
  context: HassContext;
}

/**
 * Interface representing the generic attributes of a Home Assistant entity's state.
 */
export interface HassStateAttributes {
  friendly_name?: string;
  unit_of_measurement?: string;
  icon?: string;
  entity_picture?: string;
  supported_features?: number;
  hidden?: boolean;
  assumed_state?: boolean;
  device_class?: string;
  state_class?: string;
  restored?: boolean;
}

/**
 * Interface representing the attributes of a Home Assistant select entity's state.
 */
export interface HassStateSelectAttributes {
  options: string[]; // List of available options for the select entity
}

/**
 * Select services for the select domain.
 *
 * Call via {@link HomeAssistant.callService}:
 *
 * @example
 * await ha.callService('select', SelectService.SELECT_OPTION, 'select.living_room_mode', { option: 'Eco' });
 * @example
 * await ha.callService('select', SelectService.SELECT_NEXT, 'select.living_room_mode', { cycle: false });
 */
export enum SelectService {
  SELECT_FIRST = 'select_first',
  SELECT_LAST = 'select_last',
  SELECT_NEXT = 'select_next',
  SELECT_OPTION = 'select_option',
  SELECT_PREVIOUS = 'select_previous',
}

/** Select service/attribute keys for the select domain. */
export enum SelectAttribute {
  CYCLE = 'cycle',
  OPTIONS = 'options',
  OPTION = 'option',
}

/**
 * Interface representing the attributes of a Home Assistant media player entity's state.
 */
export interface HassStateMediaPlayerAttributes {
  app_id?: string | null;
  app_name?: string | null;
  group_members?: string[] | null;
  source?: string | null;
  source_list?: string[] | null;
  volume_level?: number | null; // Volume level of the media player (0..1).
  is_volume_muted?: boolean | null;
  media_content_id?: string | null;
  media_content_type?: MediaType | string | null;
  announce?: boolean | null;
  media_duration?: number | null; // Duration in seconds.
  enqueue?: MediaPlayerEnqueue | boolean | null;
  media_position?: number | null; // Position in seconds.
  media_position_updated_at?: string | null; // ISO timestamp.
  media_image_url?: string | null;
  media_image_remotely_accessible?: boolean | null;
  media_title?: string | null;
  media_artist?: string | null;
  media_album_name?: string | null;
  media_album_artist?: string | null;
  media_track?: number | null;
  media_series_title?: string | null;
  media_season?: string | number | null;
  media_episode?: string | number | null;
  media_channel?: string | null;
  media_playlist?: string | null;
  shuffle?: boolean | null;
  repeat?: RepeatMode | string | null;
  sound_mode?: string | null;
  sound_mode_list?: string[] | null;
  seek_position?: number | null;
  search_query?: string | null;
  entity_picture_local?: string | null;
  media_filter_classes?: string[] | null;
  extra?: Record<string, HomeAssistantPrimitive> | null;
  supported_features?: MediaPlayerEntityFeature;
}

/** Media player services for the media_player domain. */
export enum MediaPlayerService {
  BROWSE_MEDIA = 'browse_media',
  CLEAR_PLAYLIST = 'clear_playlist',
  JOIN = 'join',
  MEDIA_NEXT_TRACK = 'media_next_track',
  MEDIA_PAUSE = 'media_pause',
  MEDIA_PLAY = 'media_play',
  MEDIA_PLAY_PAUSE = 'media_play_pause',
  MEDIA_PREVIOUS_TRACK = 'media_previous_track',
  MEDIA_SEEK = 'media_seek',
  MEDIA_STOP = 'media_stop',
  PLAY_MEDIA = 'play_media',
  REPEAT_SET = 'repeat_set',
  SEARCH_MEDIA = 'search_media',
  SELECT_SOUND_MODE = 'select_sound_mode',
  SELECT_SOURCE = 'select_source',
  SHUFFLE_SET = 'shuffle_set',
  TOGGLE = 'toggle',
  TURN_OFF = 'turn_off',
  TURN_ON = 'turn_on',
  UNJOIN = 'unjoin',
  VOLUME_DOWN = 'volume_down',
  VOLUME_MUTE = 'volume_mute',
  VOLUME_SET = 'volume_set',
  VOLUME_UP = 'volume_up',
}

/** Media player attribute keys for the media_player domain. */
export enum MediaPlayerAttribute {
  APP_ID = 'app_id',
  APP_NAME = 'app_name',
  ENTITY_PICTURE_LOCAL = 'entity_picture_local',
  GROUP_MEMBERS = 'group_members',
  INPUT_SOURCE = 'source',
  INPUT_SOURCE_LIST = 'source_list',
  MEDIA_ALBUM_ARTIST = 'media_album_artist',
  MEDIA_ALBUM_NAME = 'media_album_name',
  MEDIA_ANNOUNCE = 'announce',
  MEDIA_ARTIST = 'media_artist',
  MEDIA_CHANNEL = 'media_channel',
  MEDIA_CONTENT_ID = 'media_content_id',
  MEDIA_CONTENT_TYPE = 'media_content_type',
  MEDIA_DURATION = 'media_duration',
  MEDIA_ENQUEUE = 'enqueue',
  MEDIA_EPISODE = 'media_episode',
  MEDIA_EXTRA = 'extra',
  MEDIA_FILTER_CLASSES = 'media_filter_classes',
  MEDIA_IMAGE_REMOTELY_ACCESSIBLE = 'media_image_remotely_accessible',
  MEDIA_IMAGE_URL = 'media_image_url',
  MEDIA_PLAYLIST = 'media_playlist',
  MEDIA_POSITION = 'media_position',
  MEDIA_POSITION_UPDATED_AT = 'media_position_updated_at',
  MEDIA_REPEAT = 'repeat',
  MEDIA_SEARCH_QUERY = 'search_query',
  MEDIA_SEASON = 'media_season',
  MEDIA_SEEK_POSITION = 'seek_position',
  MEDIA_SERIES_TITLE = 'media_series_title',
  MEDIA_SHUFFLE = 'shuffle',
  MEDIA_TITLE = 'media_title',
  MEDIA_TRACK = 'media_track',
  MEDIA_VOLUME_LEVEL = 'volume_level',
  MEDIA_VOLUME_MUTED = 'is_volume_muted',
  SOUND_MODE = 'sound_mode',
  SOUND_MODE_LIST = 'sound_mode_list',
}

/** State of media player entities. */
export enum MediaPlayerState {
  OFF = 'off',
  ON = 'on',
  IDLE = 'idle',
  PLAYING = 'playing',
  PAUSED = 'paused',
  STANDBY = 'standby',
  BUFFERING = 'buffering',
}

/** Media class for media player entities. */
export enum MediaClass {
  ALBUM = 'album',
  APP = 'app',
  ARTIST = 'artist',
  CHANNEL = 'channel',
  COMPOSER = 'composer',
  CONTRIBUTING_ARTIST = 'contributing_artist',
  DIRECTORY = 'directory',
  EPISODE = 'episode',
  GAME = 'game',
  GENRE = 'genre',
  IMAGE = 'image',
  MOVIE = 'movie',
  MUSIC = 'music',
  PLAYLIST = 'playlist',
  PODCAST = 'podcast',
  SEASON = 'season',
  TRACK = 'track',
  TV_SHOW = 'tv_show',
  URL = 'url',
  VIDEO = 'video',
}

/** Media type for media player entities. */
export enum MediaType {
  ALBUM = 'album',
  APP = 'app',
  APPS = 'apps',
  ARTIST = 'artist',
  CHANNEL = 'channel',
  CHANNELS = 'channels',
  COMPOSER = 'composer',
  CONTRIBUTING_ARTIST = 'contributing_artist',
  EPISODE = 'episode',
  GAME = 'game',
  GENRE = 'genre',
  IMAGE = 'image',
  MOVIE = 'movie',
  MUSIC = 'music',
  PLAYLIST = 'playlist',
  PODCAST = 'podcast',
  SEASON = 'season',
  TRACK = 'track',
  TVSHOW = 'tvshow',
  URL = 'url',
  VIDEO = 'video',
}

/** Repeat mode for media player entities. */
export enum RepeatMode {
  ALL = 'all',
  OFF = 'off',
  ONE = 'one',
}

/** Device class for media players. */
export enum MediaPlayerDeviceClass {
  TV = 'tv',
  SPEAKER = 'speaker',
  RECEIVER = 'receiver',
}

/** Enqueue types for playing media. */
export enum MediaPlayerEnqueue {
  ADD = 'add',
  NEXT = 'next',
  PLAY = 'play',
  REPLACE = 'replace',
}

/** Supported features of the media player entity. */
export enum MediaPlayerEntityFeature {
  PAUSE = 1,
  SEEK = 2,
  VOLUME_SET = 4,
  VOLUME_MUTE = 8,
  PREVIOUS_TRACK = 16,
  NEXT_TRACK = 32,
  TURN_ON = 128,
  TURN_OFF = 256,
  PLAY_MEDIA = 512,
  VOLUME_STEP = 1024,
  SELECT_SOURCE = 2048,
  STOP = 4096,
  CLEAR_PLAYLIST = 8192,
  PLAY = 16384,
  SHUFFLE_SET = 32768,
  SELECT_SOUND_MODE = 65536,
  BROWSE_MEDIA = 131072,
  REPEAT_SET = 262144,
  GROUPING = 524288,
  MEDIA_ANNOUNCE = 1048576,
  MEDIA_ENQUEUE = 2097152,
  SEARCH_MEDIA = 4194304,
}

/**
 * Interface representing the attributes of a Home Assistant light entity's state.
 */
export interface HassStateLightAttributes {
  effect_list: string[] | null; // List of effects available for the light
  effect: string | null; // Current effect of the light
  supported_color_modes: ColorMode[] | null; // List of supported color modes
  color_mode: ColorMode | null; // Current color mode of the light
  brightness: number | null;
  color_temp_kelvin: number | null;
  min_color_temp_kelvin: number | null;
  max_color_temp_kelvin: number | null;
  xy_color: [number, number] | null; // XY color values
  hs_color: [number, number] | null; // Hue and saturation color values
  rgb_color: [number, number, number] | null; // RGB color values
  rgbw_color: [number, number, number, number] | null; // RGBW color values
  rgbww_color: [number, number, number, number, number] | null; // RGBWW color values
  supported_features?: LightEntityFeature; // Supported features of the light entity
}

/** Supported features of the light entity. */
export enum LightEntityFeature {
  EFFECT = 4,
  FLASH = 8,
  TRANSITION = 32,
}

/**
 * Enum representing the possible color modes of a Home Assistant light entity.
 */
export enum ColorMode {
  UNKNOWN = 'unknown', // """Ambiguous color mode"""
  ONOFF = 'onoff', // """Must be the only supported mode"""
  BRIGHTNESS = 'brightness', // """Must be the only supported mode"""
  COLOR_TEMP = 'color_temp',
  HS = 'hs',
  XY = 'xy',
  RGB = 'rgb',
  RGBW = 'rgbw',
  RGBWW = 'rgbww',
  WHITE = 'white',
}

// Color mode of the light
export const ATTR_COLOR_MODE = 'color_mode';
// List of color modes supported by the light
export const ATTR_SUPPORTED_COLOR_MODES = 'supported_color_modes';
// Float that represents transition time in seconds to make change.
export const ATTR_TRANSITION = 'transition';
// Lists holding color values
export const ATTR_RGB_COLOR = 'rgb_color';
export const ATTR_RGBW_COLOR = 'rgbw_color';
export const ATTR_RGBWW_COLOR = 'rgbww_color';
export const ATTR_XY_COLOR = 'xy_color';
export const ATTR_HS_COLOR = 'hs_color';
export const ATTR_COLOR_TEMP_KELVIN = 'color_temp_kelvin';
export const ATTR_MIN_COLOR_TEMP_KELVIN = 'min_color_temp_kelvin';
export const ATTR_MAX_COLOR_TEMP_KELVIN = 'max_color_temp_kelvin';
export const ATTR_COLOR_NAME = 'color_name';
export const ATTR_WHITE = 'white';
// Default to the Philips Hue value that HA has always assumed
// https://developers.meethue.com/documentation/core-concepts
export const DEFAULT_MIN_KELVIN = 2000; // 500 mireds
export const DEFAULT_MAX_KELVIN = 6535; // 153 mireds

export const DIRECTION_FORWARD = 'forward';
export const DIRECTION_REVERSE = 'reverse';

/**
 * Interface representing the attributes of a Home Assistant fan entity's state.
 */
export interface HassStateFanAttributes {
  preset_modes: ('auto' | 'low' | 'medium' | 'high' | 'natural_wind' | 'sleep_wind')[] | null; // List of supported fan modes
  preset_mode: 'auto' | 'low' | 'medium' | 'high' | 'natural_wind' | 'sleep_wind' | null; // Current preset mode of the fan (e.g., "auto") but also the state of the fan entity
  percentage: number | null; // Current speed setting. Default is 0.
  direction: typeof DIRECTION_FORWARD | typeof DIRECTION_REVERSE | null; // Current direction of the fan
  oscillating: boolean | null; // Whether the fan is oscillating
  speed_count: number; // Number of speed steps supported by the fan. Default is 100.
  supported_features?: FanEntityFeature; // Supported features of the fan entity
}

/** Supported features of the fan entity. */
export enum FanEntityFeature {
  SET_SPEED = 1,
  OSCILLATE = 2,
  DIRECTION = 4,
  PRESET_MODE = 8,
  TURN_OFF = 16,
  TURN_ON = 32,
}

/**
 * Interface representing the attributes of a Home Assistant cover entity's state.
 */
export interface HassStateCoverAttributes {
  is_closed?: boolean | null; // Whether the cover is closed. Null is unknown.
  current_position?: number | null; // Current position of the cover. Null is unknown, 0 is closed, 100 is fully open.
  current_tilt_position?: number | null; // Current tilt position of the cover. Null is unknown, 0 is closed, 100 is fully open.
  supported_speeds?: string[]; // Supported speeds for open, close, and set position operations, including custom names.
  supported_features?: CoverEntityFeature; // Supported features of the cover entity
}

/** Supported features of the cover entity. */
export enum CoverEntityFeature {
  OPEN = 1,
  CLOSE = 2,
  SET_POSITION = 4,
  STOP = 8,
  OPEN_TILT = 16,
  CLOSE_TILT = 32,
  STOP_TILT = 64,
  SET_TILT_POSITION = 128,
  SPEED = 256,
}

/** Standard speeds for cover entities. Omit speed to use the device's default speed. */
export enum CoverSpeed {
  FAST = 'fast',
  MEDIUM = 'medium',
  SLOW = 'slow',
}

/** Device class for cover. */
export enum CoverDeviceClass {
  // Refer to the cover dev docs for device class descriptions
  AWNING = 'awning',
  BLIND = 'blind',
  CURTAIN = 'curtain',
  DAMPER = 'damper',
  DOOR = 'door',
  GARAGE = 'garage',
  GATE = 'gate',
  SHADE = 'shade',
  SHUTTER = 'shutter',
  WINDOW = 'window',
}

/** State of Cover entities. */
export enum CoverState {
  OPENING = 'opening',
  CLOSING = 'closing',
  CLOSED = 'closed',
  OPEN = 'open',
}

/**
 * Interface representing the attributes of a Home Assistant valve entity's state.
 */
export interface HassStateValveAttributes {
  current_position?: number | null; // Current status percentage of the valve. Null is unknown, 0 is closed, 100 is fully open.
  supported_features?: ValveEntityFeature; // Supported features of the valve entity
}

/** Supported features of the valve entity. */
export enum ValveEntityFeature {
  OPEN = 1,
  CLOSE = 2,
  SET_POSITION = 4,
  STOP = 8,
}

/** Device class for valve. */
export enum ValveDeviceClass {
  // Refer to the valve dev docs for device class descriptions
  WATER = 'water',
  GAS = 'gas',
}

/** State of Valve entities. */
export enum ValveState {
  OPENING = 'opening',
  CLOSING = 'closing',
  CLOSED = 'closed',
  OPEN = 'open',
}

/**
 * Interface representing the attributes of a Home Assistant vacuum entity's state.
 */
export interface HassStateVacuumAttributes {
  activity: VacuumActivity; // Current state of the vacuum.
  cleaned_area?: number; // Total area cleaned in square meters.
  fan_speed?: string; // Implementation-specific fan speed setting.
  fan_speed_list?: string[]; // List of supported implementation-specific fan speed settings.
  battery_level?: number; // Current battery level as a percentage.
  battery_icon?: string; // Icon representing the battery status.
  supported_features?: VacuumEntityFeature; // Supported features of the vacuum entity
}

/** Supported features of the vacuum entity. */
export enum VacuumEntityFeature {
  TURN_ON = 1, // Deprecated, not supported by StateVacuumEntity
  TURN_OFF = 2, // Deprecated, not supported by StateVacuumEntity
  PAUSE = 4,
  STOP = 8,
  RETURN_HOME = 16,
  FAN_SPEED = 32,
  BATTERY = 64,
  STATUS = 128, // Deprecated, not supported by StateVacuumEntity
  SEND_COMMAND = 256,
  LOCATE = 512,
  CLEAN_SPOT = 1024,
  MAP = 2048,
  STATE = 4096, // Must be set by vacuum platforms derived from StateVacuumEntity
  START = 8192,
  CLEAN_AREA = 16384,
}
/** Vacuum activity states. */
export enum VacuumActivity {
  CLEANING = 'cleaning',
  DOCKED = 'docked',
  IDLE = 'idle',
  PAUSED = 'paused',
  RETURNING = 'returning',
  ERROR = 'error',
}

/**
 * Interface representing the attributes of a Home Assistant climate entity's state.
 */
export interface HassStateClimateAttributes {
  hvac_modes: HVACMode[]; // List of supported HVAC modes. Fixed set of strings defined by Home Assistant.
  hvac_mode: HVACMode | null; // Current HVAC mode but also the state of the climate entity
  hvac_action?: HVACAction | null; // Current HVAC action
  preset_modes?: ('none' | 'eco' | 'away' | 'boost' | 'comfort' | 'home' | 'sleep' | 'activity')[]; // List of supported preset modes
  preset_mode?: 'none' | 'eco' | 'away' | 'boost' | 'comfort' | 'home' | 'sleep' | 'activity' | null; // Current preset mode
  fan_modes?: ('on' | 'off' | 'auto' | 'low' | 'medium' | 'high' | 'top' | 'middle' | 'focus' | 'diffuse')[]; // List of supported fan modes
  fan_mode?: 'on' | 'off' | 'auto' | 'low' | 'medium' | 'high' | 'top' | 'middle' | 'focus' | 'diffuse' | null; // Current fan mode
  current_humidity: number | null; // Current humidity of the climate entity
  current_temperature: number | null; // Current temperature of the climate entity
  temperature?: number | null; // Target temperature setting for the climate entity (not in heat_cool thermostats)
  target_temp_high?: number | null; // Target high temperature setting (for heat_cool thermostats)
  target_temp_low?: number | null; // Target low temperature setting (for heat_cool thermostats)
  min_temp: number; // Minimum temperature setting. Default is DEFAULT_MIN_TEMP.
  max_temp: number; // Maximum temperature setting. Default is DEFAULT_MAX_TEMP.
  min_humidity: number; // Minimum humidity setting. Default is DEFAULT_MIN_HUMIDITY.
  max_humidity: number; // Maximum humidity setting. Default is DEFAULT_MAX_HUMIDITY.
  temperature_unit: UnitOfTemperature.CELSIUS | UnitOfTemperature.FAHRENHEIT; // Unit of measurement for temperature (e.g., "°C" or "°F")
  supported_features?: ClimateEntityFeature; // Supported features of the climate entity
}

/** Supported features of the climate entity.*/
export enum ClimateEntityFeature {
  TARGET_TEMPERATURE = 1,
  TARGET_TEMPERATURE_RANGE = 2,
  TARGET_HUMIDITY = 4,
  FAN_MODE = 8,
  PRESET_MODE = 16,
  SWING_MODE = 32,
  TURN_OFF = 128,
  TURN_ON = 256,
  SWING_HORIZONTAL_MODE = 512,
}

/** HVAC mode for climate devices. */
export enum HVACMode {
  /** All activity disabled / Device is off/standby */
  OFF = 'off',
  /** Heating */
  HEAT = 'heat',
  /** Cooling */
  COOL = 'cool',
  /** The device supports heating/cooling to a range */
  HEAT_COOL = 'heat_cool',
  /** The temperature is set based on a schedule, learned behavior, AI or some other related mechanism. User is not able to adjust the temperature */
  AUTO = 'auto',
  /** Device is in Dry/Humidity mode */
  DRY = 'dry',
  /** Only the fan is on, not fan and another mode like cool */
  FAN_ONLY = 'fan_only',
}

/** HVAC action for climate devices */
export enum HVACAction {
  COOLING = 'cooling',
  DEFROSTING = 'defrosting',
  DRYING = 'drying',
  FAN = 'fan',
  HEATING = 'heating',
  IDLE = 'idle',
  OFF = 'off',
  PREHEATING = 'preheating',
}

// Possible climate fan state
export const CLIMATE_FAN_ON = 'on';
export const CLIMATE_FAN_OFF = 'off';
export const CLIMATE_FAN_AUTO = 'auto';
export const CLIMATE_FAN_LOW = 'low';
export const CLIMATE_FAN_MEDIUM = 'medium';
export const CLIMATE_FAN_HIGH = 'high';
export const CLIMATE_FAN_TOP = 'top';
export const CLIMATE_FAN_MIDDLE = 'middle';
export const CLIMATE_FAN_FOCUS = 'focus';
export const CLIMATE_FAN_DIFFUSE = 'diffuse';

// Possible climate swing state
export const CLIMATE_SWING_ON = 'on';
export const CLIMATE_SWING_OFF = 'off';
export const CLIMATE_SWING_BOTH = 'both';
export const CLIMATE_SWING_VERTICAL = 'vertical';
export const CLIMATE_SWING_HORIZONTAL = 'horizontal';

// Possible climate horizontal swing state
export const CLIMATE_SWING_HORIZONTAL_ON = 'on';
export const CLIMATE_SWING_HORIZONTAL_OFF = 'off';

// Default temperature and humidity limits
export const DEFAULT_MIN_TEMP = 7;
export const DEFAULT_MAX_TEMP = 35;
export const DEFAULT_MIN_HUMIDITY = 30;
export const DEFAULT_MAX_HUMIDITY = 99;

/**
 * Interface representing the attributes of a Home Assistant event entity's state.
 */
export interface HassStateEventAttributes {
  event_types: string[]; // List of event types the entity is listening to
  event_type: string | null; // Current event type the entity is listening to
  newPosition?: number;
  previousPosition?: number;
  totalNumberOfPressesCounted?: number;
}

/**
 * Enum representing the device classes for Home Assistant events.
 */
export enum EventDeviceClass {
  DOORBELL = 'doorbell',
  BUTTON = 'button',
  MOTION = 'motion',
}

/**
 * Interface representing a Home Assistant event.
 */
export interface HassEvent {
  data: {
    entity_id: string;
    new_state: HassState | null;
    old_state: HassState | null;
  };
  event_type: string;
  time_fired: string;
  origin: string; // Origin of the event (e.g., "LOCAL")
  context: HassContext;
}

/** #### UNITS OF MEASUREMENT #### */

/** Apparent power units */
export enum UnitOfApparentPower {
  /** Millivolt-ampere */
  MILLIVOLT_AMPERE = 'mVA',
  /** Volt-ampere */
  VOLT_AMPERE = 'VA',
  /** Kilovolt-ampere */
  KILO_VOLT_AMPERE = 'kVA',
}
/** Power units */
export enum UnitOfPower {
  /** Milliwatt */
  MILLIWATT = 'mW',
  /** Watt */
  WATT = 'W',
  /** Kilowatt */
  KILO_WATT = 'kW',
  /** Megawatt */
  MEGA_WATT = 'MW',
  /** Gigawatt */
  GIGA_WATT = 'GW',
  /** Terawatt */
  TERA_WATT = 'TW',
  /** British thermal units per hour */
  BTU_PER_HOUR = 'BTU/h',
}

/** Reactive power units */
export enum UnitOfReactivePower {
  /** Millivolt-ampere reactive */
  MILLIVOLT_AMPERE_REACTIVE = 'mvar',
  /** Volt-ampere reactive */
  VOLT_AMPERE_REACTIVE = 'var',
  /** Kilovolt-ampere reactive */
  KILO_VOLT_AMPERE_REACTIVE = 'kvar',
}
/** Energy units */
export enum UnitOfEnergy {
  /** Joule */
  JOULE = 'J',
  /** Kilojoule */
  KILO_JOULE = 'kJ',
  /** Megajoule */
  MEGA_JOULE = 'MJ',
  /** Gigajoule */
  GIGA_JOULE = 'GJ',
  /** Milliwatt hour */
  MILLIWATT_HOUR = 'mWh',
  /** Watt hour */
  WATT_HOUR = 'Wh',
  /** Kilowatt hour */
  KILO_WATT_HOUR = 'kWh',
  /** Megawatt hour */
  MEGA_WATT_HOUR = 'MWh',
  /** Gigawatt hour */
  GIGA_WATT_HOUR = 'GWh',
  /** Terawatt hour */
  TERA_WATT_HOUR = 'TWh',
  /** Calorie */
  CALORIE = 'cal',
  /** Kilocalorie */
  KILO_CALORIE = 'kcal',
  /** Megacalorie */
  MEGA_CALORIE = 'Mcal',
  /** Gigacalorie */
  GIGA_CALORIE = 'Gcal',
}
/** Reactive energy units */
export enum UnitOfReactiveEnergy {
  /** Volt-ampere reactive hour */
  VOLT_AMPERE_REACTIVE_HOUR = 'varh',
  /** Kilovolt-ampere reactive hour */
  KILO_VOLT_AMPERE_REACTIVE_HOUR = 'kvarh',
}
/** Energy Distance units */
export enum UnitOfEnergyDistance {
  /** Kilowatt hour per 100 kilometers */
  KILO_WATT_HOUR_PER_100_KM = 'kWh/100km',
  /** Watt hour per kilometer */
  WATT_HOUR_PER_KM = 'Wh/km',
  /** Miles per kilowatt hour */
  MILES_PER_KILO_WATT_HOUR = 'mi/kWh',
  /** Kilometers per kilowatt hour */
  KM_PER_KILO_WATT_HOUR = 'km/kWh',
}
/** Electric current units */
export enum UnitOfElectricCurrent {
  /** Milliampere */
  MILLIAMPERE = 'mA',
  /** Ampere */
  AMPERE = 'A',
}
/** Electric potential units */
export enum UnitOfElectricPotential {
  /** Microvolt */
  MICROVOLT = 'μV',
  /** Millivolt */
  MILLIVOLT = 'mV',
  /** Volt */
  VOLT = 'V',
  /** Kilovolt */
  KILOVOLT = 'kV',
  /** Megavolt */
  MEGAVOLT = 'MV',
}
/** Degree units */
export const DEGREE = '°';
/** Currency units */
export enum Currency {
  EURO = '€',
  DOLLAR = '$',
  CENT = '¢',
}
/** Temperature units. */
export enum UnitOfTemperature {
  CELSIUS = '°C',
  FAHRENHEIT = '°F',
  KELVIN = 'K',
}
/** Time units */
export enum UnitOfTime {
  MICROSECONDS = 'μs',
  MILLISECONDS = 'ms',
  SECONDS = 's',
  MINUTES = 'min',
  HOURS = 'h',
  DAYS = 'd',
  WEEKS = 'w',
  MONTHS = 'm',
  YEARS = 'y',
}
/** Length units */
export enum UnitOfLength {
  MILLIMETERS = 'mm',
  CENTIMETERS = 'cm',
  METERS = 'm',
  KILOMETERS = 'km',
  INCHES = 'in',
  FEET = 'ft',
  YARDS = 'yd',
  MILES = 'mi',
  NAUTICAL_MILES = 'nmi',
}
/** Frequency units */
export enum UnitOfFrequency {
  HERTZ = 'Hz',
  KILOHERTZ = 'kHz',
  MEGAHERTZ = 'MHz',
  GIGAHERTZ = 'GHz',
}
/** Pressure units */
export enum UnitOfPressure {
  MILLIPASCAL = 'mPa',
  PA = 'Pa',
  HPA = 'hPa',
  KPA = 'kPa',
  BAR = 'bar',
  CBAR = 'cbar',
  MBAR = 'mbar',
  MMHG = 'mmHg',
  INHG = 'inHg',
  INH2O = 'inH₂O',
  PSI = 'psi',
}
/** Sound pressure units */
export enum UnitOfSoundPressure {
  DECIBEL = 'dB',
  WEIGHTED_DECIBEL_A = 'dBA',
}
/** Volume units */
export enum UnitOfVolume {
  CUBIC_FEET = 'ft³',
  CENTUM_CUBIC_FEET = 'CCF',
  MILLE_CUBIC_FEET = 'MCF',
  CUBIC_METERS = 'm³',
  LITERS = 'L',
  MILLILITERS = 'mL',
  GALLONS = 'gal',
  FLUID_OUNCES = 'fl. oz.',
}
/** Volume Flow Rate units */
export enum UnitOfVolumeFlowRate {
  CUBIC_METERS_PER_HOUR = 'm³/h',
  CUBIC_METERS_PER_MINUTE = 'm³/min',
  CUBIC_METERS_PER_SECOND = 'm³/s',
  CUBIC_FEET_PER_MINUTE = 'ft³/min',
  LITERS_PER_HOUR = 'L/h',
  LITERS_PER_MINUTE = 'L/min',
  LITERS_PER_SECOND = 'L/s',
  GALLONS_PER_HOUR = 'gal/h',
  GALLONS_PER_MINUTE = 'gal/min',
  GALLONS_PER_DAY = 'gal/d',
  MILLILITERS_PER_SECOND = 'mL/s',
}
export enum UnitOfArea {
  /** Square meters */
  SQUARE_METERS = 'm²',
  /** Square centimeters */
  SQUARE_CENTIMETERS = 'cm²',
  /** Square kilometers */
  SQUARE_KILOMETERS = 'km²',
  /** Square millimeters */
  SQUARE_MILLIMETERS = 'mm²',
  SQUARE_INCHES = 'in²',
  SQUARE_FEET = 'ft²',
  SQUARE_YARDS = 'yd²',
  SQUARE_MILES = 'mi²',
  ACRES = 'ac',
  HECTARES = 'ha',
}
/** Mass units */
export enum UnitOfMass {
  /** Grams */
  GRAMS = 'g',
  KILOGRAMS = 'kg',
  MILLIGRAMS = 'mg',
  MICROGRAMS = 'μg',
  OUNCES = 'oz',
  POUNDS = 'lb',
  STONES = 'st',
}
export enum UnitOfConductivity {
  /** Siemens per centimeter */
  SIEMENS_PER_CM = 'S/cm',
  /** Microsiemens per centimeter */
  MICROSIEMENS_PER_CM = 'μS/cm',
  /** Millisiemens per centimeter */
  MILLISIEMENS_PER_CM = 'mS/cm',
}
/**
 * Interface representing the unit system used in Home Assistant.
 */
export interface HassUnitSystem {
  /** 'km' or 'mi' */
  length: string;
  /** 'mm' or 'in' */
  accumulated_precipitation: string;
  /** 'g' or 'lb' */
  mass: string;
  /** 'Pa' or 'inHg' */
  pressure: string;
  /** '°C' or '°F' */
  temperature: UnitOfTemperature.CELSIUS | UnitOfTemperature.FAHRENHEIT;
  /** 'L' or 'gal' */
  volume: string;
  /** 'm/s' or 'mph' */
  wind_speed: string;
}

/**
 * Interface representing the configuration of Home Assistant.
 */
export interface HassConfig {
  latitude: number;
  longitude: number;
  elevation: number;
  unit_system: HassUnitSystem;
  location_name: string;
  time_zone: string;
  components: string[];
  config_dir: string;
  whitelist_external_dirs: string[];
  allowlist_external_dirs: string[];
  allowlist_external_urls: string[];
  version: string;
  config_source: string;
  recovery_mode: boolean;
  state: string;
  external_url: string | null;
  internal_url: string | null;
  currency: string;
  country: string;
  language: string;
  safe_mode: boolean;
  debug: boolean;
  radius: number;
}

export interface HassService {
  [key: string]: object;
}

export interface HassServices {
  [key: string]: HassService;
}

export type HassWebSocketResponse =
  | HassWebSocketResponseAuthRequired
  | HassWebSocketResponseAuthOk
  | HassWebSocketResponseAuthInvalid
  | HassWebSocketResponsePong
  | HassWebSocketResponseEvent
  | HassWebSocketResponseResult;

export interface HassWebSocketResponseAuthRequired {
  type: 'auth_required';
  ha_version: string; // i.e. "2021.12.0"
}

export interface HassWebSocketResponseAuthOk {
  type: 'auth_ok';
  ha_version: string; // i.e. "2021.12.0"
}

export interface HassWebSocketResponseAuthInvalid {
  type: 'auth_invalid';
  message: string; // i.e. "Invalid access token"
}

export interface HassWebSocketResponsePong {
  type: 'pong';
  id: number; // The id of the ping request that this pong is responding to
}

export interface HassWebSocketResponseEvent {
  id: number; // The id of the subscribe request that this event is responding to
  type: 'event';
  event: HassEvent;
}

export interface HassWebSocketResponseResult {
  id: number; // The id of the subscribe_events request that this response is responding to
  type: 'result';
  success: boolean;
  result: null; // The result is null for subscribe_events responses
  error?: { code: string; message: string }; // Error object for the response with success false
}

export interface HassWebSocketResponseSuccess {
  id: number; // The id of the fetch request that this response is responding to
  type: 'result';
  success: true;
  result: unknown;
}

export interface HassWebSocketResponseError {
  id: number; // The id of the fetch request that this response is responding to
  type: 'result';
  success: false;
  error: { code: string; message: string }; // Error object for the response with success false
}

export interface HassWebSocketResponseFetch {
  id: number; // The id of the fetch request that this response is responding to
  type: 'result';
  success: boolean;
  result: HassConfig | HassServices | HassDevice[] | HassEntity[] | HassState[] | HassArea[] | HassLabel[] | null; // The result of the fetch command, can be null if the fetch fails or does not return a result
  error?: { code: string; message: string }; // Error object for the response with success false
}

export interface HassWebSocketResponseCallService {
  id: number; // The id of the call_service request that this response is responding to
  type: 'result';
  success: boolean;
  result: { context: HassContext; response: unknown };
  error?: { code: string; message: string }; // Error object for the response with success false
}

export interface HassWebSocketRequestAuth {
  type: 'auth';
  access_token: string;
}

export interface HassWebSocketRequestPing {
  type: 'ping';
  id: number;
}

export interface HassWebSocketRequestFetch {
  id: number;
  type: string; // The data to fetch: get_config, get_services, get_states...
}

export interface HassWebSocketRequestCallService {
  id: number;
  type: 'call_service';
  domain: string;
  service: string;
  service_data?: { entity_id: string } & Record<string, HomeAssistantPrimitive>; // Optional service data to send with the service call
  target?: {
    entity_id: string;
  };
  return_response?: boolean; // Optional flag to return a response from the service call, defaults to false. Must be included for service actions that return response data. Fails for service actions that return response data.
}

export interface HassWebSocketRequestSubscribeEvents {
  id: number;
  type: 'subscribe_events';
  event_type?: string; // Optional event type to subscribe to specific events (i.e. state_changed), if not provided all events are subscribed
}

export interface HassWebSocketRequestSubscribeEntities {
  id: number;
  type: 'subscribe_entities';
  entity_ids: string[]; // The entity ids to receive the state changes for
}

/**
 * Compressed context sent by the subscribe_entities command: only the id as a string when parent_id and user_id are null, otherwise the changed fields.
 */
export type HassCompressedContext = string | Partial<HassContext>;

/**
 * Compressed state sent by the subscribe_entities command for added entities (the initial snapshot or a new entity).
 */
export interface HassCompressedState {
  s: string; // state
  a: HassState['attributes']; // attributes
  c: HassCompressedContext; // context
  lc: number; // last_changed timestamp in seconds
  lu?: number; // last_updated timestamp in seconds, omitted when equal to last_changed
}

/**
 * Compressed state diff sent by the subscribe_entities command for changed entities.
 */
export interface HassCompressedStateDiff {
  '+'?: Partial<HassCompressedState>; // Changed values and added or changed attributes
  '-'?: { a: string[] }; // Removed attributes
}

/**
 * Event sent by the subscribe_entities command.
 */
export interface HassCompressedStatesEvent {
  a?: Record<string, HassCompressedState>; // Added entities
  c?: Record<string, HassCompressedStateDiff>; // Changed entities
  r?: string[]; // Removed entities
}

export interface HassWebSocketRequestUnsubscribeEvents {
  id: number;
  type: 'unsubscribe_events';
  subscription: number; // ID of the subscription to unsubscribe from
}

export type HomeAssistantPrimitive = string | number | bigint | boolean | object | null | undefined;
