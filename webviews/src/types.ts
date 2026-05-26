export interface PlcDocumentMessage {
  uri: string;
  controller: { id: string; name: string; processorType?: string; revision?: string };
  programs: Array<{
    id: string;
    name: string;
    routines: Array<{
      id: string;
      name: string;
      type: string;
      programName?: string;
      aoiName?: string;
      rungs: Array<{ id: string; number: string; text: string }>;
      stLines: Array<{ id: string; number: string; text: string }>;
    }>;
    tags: PlcTag[];
  }>;
  tags: { controller: PlcTag[]; all: PlcTag[]; programs: Record<string, PlcTag[]> };
  dataTypes: DataTypeNode[];
  modules: ModuleNode[];
  aois: AoiNode[];
  diagnostics: Array<{ code: string; message: string; severity: string }>;
  theme: Record<string, string | number | boolean>;
  ladderDebug?: {
    breakpoints: Record<string, boolean>;
    currentInstructionId?: string;
    instructions: Record<
      string,
      Array<{
        id: string;
        mnemonic: string;
        operands: string[];
        path: string;
        sourceUri: string;
        line: number;
        start: number;
        end: number;
      }>
    >;
  };
  view?: "ladder" | "tags" | "aoi";
  routineId?: string;
  programName?: string;
  aoiId?: string;
  detailKind?: "dataType" | "module";
  dataTypeName?: string;
  moduleId?: string;
}

export interface PlcTag {
  id: string;
  name: string;
  tagType?: string;
  dataType: string;
  scope: "controller" | "program";
  programName?: string;
  aliasFor?: string;
  dimensions?: string;
  radix?: string;
  constant?: string;
  externalAccess?: string;
  value?: string;
  readOnly?: boolean;
  source?: "l5x" | "module";
}

export interface DataTypeNode {
  id: string;
  name: string;
  family?: string;
  class?: string;
  members: Array<{
    name: string;
    dataType: string;
    dimensions?: string;
    radix?: string;
    hidden?: string;
    target?: string;
    bitNumber?: string;
    externalAccess?: string;
  }>;
}

export interface ModuleNode {
  id: string;
  name: string;
  catalogNumber?: string;
  major?: string;
  minor?: string;
  inhibited?: string;
  majorFault?: string;
  ports: Array<{ id: string; address?: string; type?: string; upstream?: string }>;
}

export interface AoiNode {
  id: string;
  name: string;
  revision?: string;
  parameters: AoiParameter[];
  localTags: AoiLocalTag[];
  routines: Array<{
    id: string;
    name: string;
    type: string;
    programName?: string;
    aoiName?: string;
    rungs: Array<{ id: string; number: string; text: string }>;
    stLines: Array<{ id: string; number: string; text: string }>;
  }>;
}

export interface AoiParameter {
  id: string;
  name: string;
  dataType: string;
  usage?: string;
  tagType?: string;
  radix?: string;
  required?: string;
  visible?: string;
  externalAccess?: string;
  description?: string;
}

export interface AoiLocalTag {
  id: string;
  name: string;
  dataType: string;
  radix?: string;
  externalAccess?: string;
  value?: string;
}
