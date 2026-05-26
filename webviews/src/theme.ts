export interface WebviewThemeSettings {
  themeBrand?: string;
  themeBackground?: string;
  themeText?: string;
}

export function applyTheme(settings: WebviewThemeSettings): void {
  const root = document.documentElement;
  setOptionalOverride(root, "--primary", settings.themeBrand);
  setOptionalOverride(root, "--background", settings.themeBackground);
  setOptionalOverride(root, "--foreground", settings.themeText);
}

function setOptionalOverride(root: HTMLElement, variableName: string, value: string | undefined): void {
  if (value && value.trim().length > 0) {
    root.style.setProperty(variableName, value);
  } else {
    root.style.removeProperty(variableName);
  }
}
