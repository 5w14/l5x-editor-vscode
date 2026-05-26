declare const acquireVsCodeApi: <State = unknown>() => {
  postMessage(message: unknown): void;
  getState(): State | undefined;
  setState(state: State): void;
};

export const vscodeApi = acquireVsCodeApi();
