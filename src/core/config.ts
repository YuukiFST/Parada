export const APP_NAME = 'Parada';

/** Upstream operator (Sinóptico Plus / M2M) client id for Cuiabá. */
export const CLIENT_ID = '1170';
export const REST_BASE = 'https://zn5.sinopticoplus.com/api';
export const SOCKET_URL =
  'wss://websocket.zn5.m2mcontrol.com.br/socket.io/?EIO=3&transport=websocket';

export const TIMEZONE = 'America/Cuiaba';

export const MAP_CENTER = { lat: -15.601, lng: -56.0974 } as const;
/** [[west, south], [east, north]] in lng/lat. */
export const MAP_BOUNDS = [
  [-56.25, -15.88],
  [-55.76, -15.26],
] as [[number, number], [number, number]];

export const MAP_STYLE_LIGHT = 'https://tiles.openfreemap.org/styles/positron';
export const MAP_STYLE_DARK = 'https://tiles.openfreemap.org/styles/dark';
