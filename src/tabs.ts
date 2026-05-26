import * as vscode from "vscode";

export async function closeTabsForUri(uri: vscode.Uri): Promise<void> {
  const matchingTabs = vscode.window.tabGroups.all.flatMap((group) =>
    group.tabs.filter((tab) => {
      if (tab.input instanceof vscode.TabInputCustom) return false;
      return tabUris(tab).some((tabUri) => sameUri(tabUri, uri));
    }),
  );
  if (matchingTabs.length > 0) {
    await vscode.window.tabGroups.close(matchingTabs);
  }
}

function tabUris(tab: vscode.Tab): vscode.Uri[] {
  const input = tab.input as {
    uri?: vscode.Uri;
    modified?: vscode.Uri;
    original?: vscode.Uri;
    notebook?: vscode.Uri;
  };
  return [input.uri, input.modified, input.original, input.notebook].filter(
    (uri): uri is vscode.Uri => uri instanceof vscode.Uri,
  );
}

function sameUri(left: vscode.Uri, right: vscode.Uri): boolean {
  if (left.scheme === "file" && right.scheme === "file") {
    return left.fsPath.toLowerCase() === right.fsPath.toLowerCase();
  }
  return left.toString() === right.toString();
}
