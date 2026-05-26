import * as vscode from "vscode";
import { getPlcConfiguration } from "../configuration";
import type { PlcOutputChannels } from "../logging";
import { log } from "../logging";
import { requireTrustedEndpoint, requireWorkspaceTrust } from "../trust";
import { getRockwellToken, storeRockwellToken } from "./pairing";

export class RockwellAgentClient {
  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly channels: PlcOutputChannels,
  ) {}

  async pair(): Promise<void> {
    if (!requireWorkspaceTrust("Rockwell Agent pairing")) return;
    const endpoint = getPlcConfiguration().rockwellAgentEndpoint;
    if (!(await requireTrustedEndpoint(this.context, "rockwell", endpoint))) return;
    const token = await vscode.window.showInputBox({
      title: "Rockwell Agent bearer token",
      password: true,
      ignoreFocusOut: true,
    });
    if (!token) return;
    await storeRockwellToken(this.context.secrets, token);
    log(this.channels.rockwell, `Stored Rockwell Agent token for ${endpoint} in SecretStorage`);
  }

  async status(): Promise<void> {
    const endpoint = getPlcConfiguration().rockwellAgentEndpoint;
    const token = await getRockwellToken(this.context.secrets);
    const message = token
      ? `Rockwell Agent configured at ${endpoint}`
      : `Rockwell Agent token not paired for ${endpoint}`;
    log(this.channels.rockwell, message);
    await vscode.window.showInformationMessage(message);
  }
}
