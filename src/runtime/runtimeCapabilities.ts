export interface RuntimeCapabilities {
  scans: boolean;
  pause: boolean;
  step: boolean;
  breakpoints: boolean;
  tagTrace: boolean;
  snapshots: boolean;
  onlineEdit: boolean;
}

export const minimalRuntimeCapabilities: RuntimeCapabilities = {
  scans: true,
  pause: true,
  step: true,
  breakpoints: false,
  tagTrace: false,
  snapshots: false,
  onlineEdit: false,
};
