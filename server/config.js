'use strict';

const path = require('path');
const os = require('os');

const ROOT_DIR = path.resolve(__dirname, '..');
const STATIC_DIR = process.env.TESLACAM_STATIC_DIR
  ? path.resolve(process.env.TESLACAM_STATIC_DIR)
  : path.join(ROOT_DIR, 'src');

// Writable user-space directories (safe inside read-only macOS .app / Windows Program Files bundles)
const USER_DATA_DIR = process.env.TESLACAM_DATA_DIR
  ? path.resolve(process.env.TESLACAM_DATA_DIR)
  : path.join(os.homedir(), '.tdashcam-studio');

const REPORTS_DIR = process.env.TESLACAM_REPORTS_DIR
  ? path.resolve(process.env.TESLACAM_REPORTS_DIR)
  : path.join(os.homedir(), 'TDashcamStudio-Reports');

const WORK_TMP_DIR = path.join(os.tmpdir(), 'tdashcam-violation-jobs');
const SETTINGS_FILE = path.join(USER_DATA_DIR, 'settings.json');

const DEFAULT_PORT = Number(process.env.PORT) || 8188;
const DEFAULT_HOST = process.env.HOST || '0.0.0.0';

const SHENZHEN_VIOLATION_TYPES = [
  '实线变道/压实线行驶',
  '加塞/穿插等候车辆',
  '违反交通信号灯通行（闯红灯）',
  '不按导向车道行驶',
  '违法占用应急车道',
  '违法占用公交专用道',
  '逆向行驶',
  '违法停车',
  '违规掉头/转弯',
  '未礼让行人',
  '压导流线行驶',
  '车窗抛物',
  '其他交通违法行为'
];

const CAMERA_LABELS = {
  front: '前摄像头',
  back: '后摄像头',
  left: '左侧摄像头',
  right: '右侧摄像头',
  left_pillar: '左B柱摄像头',
  right_pillar: '右B柱摄像头'
};

const VALID_CAMERAS = new Set(['front', 'back', 'left', 'right', 'left_pillar', 'right_pillar']);
const VALID_PROVIDERS = new Set(['codex', 'agy', 'claude']);

module.exports = {
  ROOT_DIR,
  STATIC_DIR,
  USER_DATA_DIR,
  REPORTS_DIR,
  WORK_TMP_DIR,
  SETTINGS_FILE,
  DEFAULT_PORT,
  DEFAULT_HOST,
  SHENZHEN_VIOLATION_TYPES,
  CAMERA_LABELS,
  VALID_CAMERAS,
  VALID_PROVIDERS
};
