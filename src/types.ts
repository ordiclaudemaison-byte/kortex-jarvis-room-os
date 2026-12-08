export interface SystemTelemetry {
  hostname: string;
  platform: string;
  cpuModel: string;
  cpuCores: number;
  cpuLoadPct: number;
  ramUsedGb: number;
  ramTotalGb: number;
  ramPct: number;
  diskFreeGb?: number | null;
  diskTotalGb?: number | null;
  pcVolumePct?: number;
  controllerDetected?: boolean;
  uptimeHours: number;
  lanIp: string;
  pingMs?: number | null;
  nowPlaying?: string | null;
  cpuHistory?: number[];
  autoStartEnabled: boolean;
  agentOnline: boolean;
  isScanning: boolean;
  lastScanAt: string | null;
  scanCount: number;
}

export interface HourlyWeatherPoint {
  hour: string;
  tempC: number;
  rainPct: number;
  weatherCode: number;
}

export interface WeatherData {
  tempC: number;
  feelsLikeC: number;
  windKmh: number;
  weatherCode: number;
  hourly?: HourlyWeatherPoint[];
}

export interface AuraHealthSnapshot {
  recoveryPct: number;
  sleepPct: number;
  sleepHours: string;
  energyPct: number;
  hrvMs: number;
  rhrBpm: number;
  updatedAt: string;
}

export interface AdbAndroidDevice {
  serial: string;
  state: string;
  model: string;
  androidVersion: string;
  batteryPct: number | null;
  charging: boolean;
  brightnessPct: number | null;
  screenOn: boolean;
  ip: string | null;
}

export interface FounderProject {
  id: string;
  name: string;
  status: string;
  tiktokViews: number;
  signups: number;
  payingClients: number;
  priceEur: number;
}

export interface FounderTrackerState {
  monthlyGoalEur: number;
  projects: FounderProject[];
}

export interface CastSpeakerDevice {
  id: string;
  name: string;
  ip: string;
  volumePct: number;
  muted: boolean;
  online: boolean;
}

export interface ConnectedScreenPeer {
  id: string;
  role: 'ipad_wall' | 'phone' | 'pc_console';
  label: string;
  connectedAt: string;
}

export type DoorBannerPreset = 'open' | 'deep_work' | 'recording' | 'sleeping' | 'custom';

export interface DoorPanelState {
  preset: DoorBannerPreset;
  headline: string;
  subline: string;
  announceOnChange: boolean;
  lastIntercomAlert?: {
    message: string;
    at: string;
  } | null;
  lastReply?: {
    message: string;
    at: string;
  } | null;
}

export type DeviceProtocol =
  | 'lan_discovered'
  | 'bluetooth_host'
  | 'wiz_udp'
  | 'govee_udp'
  | 'wled_http'
  | 'shelly_http'
  | 'home_assistant'
  | 'webhook';

export interface RoomDevice {
  id: string;
  name: string;
  ip?: string;
  mac?: string;
  vendor?: string;
  category: 'light' | 'plug' | 'speaker' | 'screen' | 'sensor' | 'network';
  protocol: DeviceProtocol;
  online: boolean;
  powerOn: boolean;
  brightness?: number;
  webhookOn?: string;
  webhookOff?: string;
  haEntityId?: string;
}

export interface RoomRoutine {
  id: string;
  name: string;
  timeHHMM: string;
  enabled: boolean;
  actionsSummary: string;
  presetType: 'morning_wakeup' | 'night_shutdown' | 'radar_brief';
  lastTriggeredDate?: string | null;
}

export interface SprintTask {
  id: string;
  day: 1 | 2;
  title: string;
  detail: string;
  done: boolean;
}

export interface ProvenVenture {
  id: string;
  title: string;
  category: string;
  score: number;
  status: 'ready_for_review' | 'approved_sprint' | 'archived';
  approvedAt?: string | null;
  provenBenchmark: string;
  mrrPotential: string;
  priceEur: number;
  pricing: string;
  problem: string;
  solution: string;
  whyItWorks: string;
  tiktokScripts: {
    angle: string;
    script: string;
  }[];
  sprintTasks: SprintTask[];
  masterPrompt: string;
  sourceLabel: string;
  sourceUrl: string;
  detectedAt: string;
  saved: boolean;
  scaffoldPath?: string;
}

export interface RawSignal {
  source: string;
  title: string;
  url: string;
  points: number;
  createdAt: string;
}

export interface RoomNote {
  id: string;
  text: string;
  done: boolean;
}

export interface AgentLogEntry {
  id: string;
  timestamp: string;
  category: 'system' | 'radar' | 'room' | 'upgrade';
  message: string;
}

export interface HomeAssistantSettings {
  baseUrl: string;
  token: string;
}

export interface JarvisChatMessage {
  id: string;
  role: 'user' | 'jarvis';
  text: string;
  actions: string[];
  at: string;
}

export interface KortexStoreState {
  ideas: ProvenVenture[];
  rawSignals: RawSignal[];
  roomDevices: RoomDevice[];
  castSpeakers: CastSpeakerDevice[];
  adbDevices: AdbAndroidDevice[];
  adbInstalled: boolean;
  connectedPeers: ConnectedScreenPeer[];
  doorPanel: DoorPanelState;
  routines: RoomRoutine[];
  agentLogs: AgentLogEntry[];
  homeAssistant: HomeAssistantSettings;
  lastScanAt: string | null;
  scanCount: number;
  roomNotes: RoomNote[];
  activeScene: RoomSceneId;
  focusEndsAt: string | null;
  sleepTimerEndsAt: string | null;
  gamingMode: boolean;
  controllerDetected: boolean;
  auraHealth: AuraHealthSnapshot;
  founderTracker: FounderTrackerState;
  ipadDimLevel: number;
  autoNightDimmer: boolean;
  jarvisAiConnected?: boolean;
  jarvisKeyHint?: string;
  jarvisSpeakOnGoogleHome?: boolean;
  jarvisHistory?: JarvisChatMessage[];
  jarvisLiveState?: {
    phase: 'idle' | 'listening' | 'thinking' | 'speaking';
    transcript: string;
    reply: string;
    ipadTab: 'core' | 'room' | 'saas' | 'settings';
    remoteListenSeq: number;
    updatedAt: string;
  };
  serverMicStatus?: {
    running: boolean;
    deviceName: string | null;
    micLevelPct: number;
    armed: boolean;
    transcribing: boolean;
    lastHeardText: string;
  };
}

export type SoundscapeMode = 'off' | 'brown_focus' | 'alpha_40hz' | 'night_rain';
export type RoomSceneId = 'deep_work' | 'night_chill' | 'morning_launch' | 'stealth';
export type WorkspaceView = 'dashboard' | 'standby_ipad' | 'ecosystem' | 'automations' | 'logs';

export interface AssistantActionResponse {
  reply: string;
  poweredByAi?: boolean;
  actions?: string[];
  spokenOnNest?: boolean;
  clientEffect?: {
    scene?: RoomSceneId;
    sound?: SoundscapeMode;
    dimLevel?: number;
    kioskMode?: boolean;
    view?: WorkspaceView;
  };
  store: KortexStoreState;
}
