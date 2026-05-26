# PLC IDE for VS Code

This repository contains the VS Code desktop extension scaffold for editing, inspecting, diffing, emulating, and debugging Studio 5000 L5X projects.

The extension uses native VS Code surfaces for commands, settings, diagnostics, output, debug integration, and tree views. React/Tailwind webviews are reserved for PLC-specific editors and runtime panels.

## Development

```powershell
npm install
npm run build
```

Launch the extension from VS Code with an Extension Development Host after building.

## Webview Hot Reload

For React/Tailwind webview work, keep the Extension Development Host open and run:

```powershell
npm run dev:webviews
```

Open an `.l5x` file in the Extension Development Host. Changes under `webviews/src` rebuild into `media/webviews`, and open PLC webviews reload automatically in development mode.

Extension-host code under `src` still requires rebuilding and reloading the Extension Development Host:

```powershell
npm run dev:extension
```
