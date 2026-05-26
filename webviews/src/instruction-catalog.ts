import type { AoiNode } from "./types";
import type { OperandMetadata, OperandUsage } from "./instruction-renderers/registry";
import { parseRailSegments } from "./ladder-rail-model";

export type InstructionKind = "inline" | "box" | "aoi" | "custom";

export interface InstructionCatalogItem {
  mnemonic: string;
  title: string;
  description: string;
  keywords: string[];
  operands: string[];
  category: string;
  kind: InstructionKind;
}

export interface AoiCatalogItem extends InstructionCatalogItem {
  aoiId: string;
  parameterNames: string[];
}

const categories = [
  "Bit",
  "Timer/Counter",
  "Compare",
  "Compute/Math",
  "Advanced Math",
  "Trigonometric",
  "Math Conversion",
  "Move/Logical",
  "Array (File)/Shift",
  "Array File/Misc.",
  "ASCII String",
  "ASCII Conversion",
  "ASCII Serial Port",
  "Program Control",
  "For Break",
  "Input/Output",
  "Alarm",
  "Equipment Phase",
  "Process",
  "PlantPAx",
  "Select/Limit",
  "Sequencer",
  "Filter",
  "Statistical",
  "Motion Move",
  "Motion Group",
  "Motion Event",
  "MCS",
  "MCSV",
  "MDF",
  "MVMT",
  "Drives",
  "Drive Safety",
  "Metal Form",
  "License",
  "Special",
  "CROUT",
  "AOI",
  "Other",
] as const;

export type InstructionCategory = (typeof categories)[number];

function item(
  mnemonic: string,
  title: string,
  description: string,
  options: {
    keywords?: string[];
    operands?: string[];
    category?: string;
    kind?: InstructionKind;
  } = {},
): InstructionCatalogItem {
  return {
    mnemonic,
    title,
    description,
    keywords: expandInstructionKeywords(
      mnemonic,
      title,
      options.keywords,
      options.category,
      options.operands,
    ),
    operands: options.operands ?? [],
    category: options.category ?? "Other",
    kind: options.kind ?? "box",
  };
}

const instructionKeywordAliases: Record<string, string[]> = {
  ABL: ["buffer line", "serial buffer", "line available", "ascii buffer"],
  ACB: ["characters in buffer", "serial buffer count", "buffer count"],
  ACL: ["clear buffer", "flush serial", "empty buffer"],
  ADD: ["plus", "sum", "addition", "increment", "add values"],
  AFI: [
    "always false",
    "false input",
    "disable",
    "disabled",
    "bypass",
    "force false",
    "block rung",
  ],
  ALMA: ["analog alarm", "process alarm", "alarm limit"],
  ALMD: ["digital alarm", "boolean alarm", "discrete alarm"],
  AND: ["bitwise and", "logical and", "mask bits"],
  AWA: ["write append", "append string", "ascii write"],
  AWT: ["write string", "ascii write", "send serial"],
  BCD_TO: ["bcd convert", "binary coded decimal", "convert bcd"],
  BSL: ["shift left", "bit shift", "left shift", "array shift"],
  BSR: ["shift right", "bit shift", "right shift", "array shift"],
  BTD: ["bit field", "distribute bits", "copy bits", "pack bits"],
  CLR: ["clear", "zero", "reset value", "empty"],
  CMP: ["expression compare", "compare expression", "condition"],
  CONCAT: ["join strings", "append string", "combine strings"],
  COP: ["copy", "copy file", "block copy", "array copy"],
  CPS: ["synchronous copy", "copy file", "atomic copy", "safe copy"],
  CPT: ["compute", "calculate", "expression", "formula", "math expression"],
  CTD: ["count down", "decrement counter", "counter down", "falling count"],
  CTU: ["count up", "increment counter", "counter up", "rising count"],
  CTUD: ["count up down", "bidirectional counter", "up down counter"],
  DELETE: ["delete string", "remove string", "substring delete"],
  DIV: ["divide", "quotient", "ratio"],
  DTR: ["data transition", "change detect", "changed value", "edge detect"],
  EQU: ["equal", "equals", "same", "compare equal"],
  EQ: ["equal", "equals", "same", "compare equal"],
  EVENT: ["event task", "trigger task", "start event"],
  FAL: ["file arithmetic", "array math", "array logic"],
  FBC: ["file bit compare", "bit comparison", "compare arrays"],
  FFL: ["fifo load", "queue load", "push queue"],
  FFU: ["fifo unload", "queue unload", "pop queue"],
  FIND: ["find string", "search string", "substring search"],
  FLL: ["fill file", "fill array", "initialize array"],
  FOR: ["loop", "repeat", "iterate", "for loop"],
  FSC: ["file search", "array search", "search compare"],
  GE: ["greater equal", "greater than equal", "at least", "minimum compare"],
  GEQ: ["greater equal", "greater than equal", "at least", "minimum compare"],
  GT: ["greater than", "above", "more than", "larger"],
  GRT: ["greater than", "above", "more than", "larger"],
  GSV: ["get system value", "read attribute", "module status", "controller status"],
  INSERT: ["insert string", "add substring", "string insert"],
  JMP: ["jump", "goto", "branch", "go to label"],
  JSR: ["subroutine", "call routine", "jump subroutine", "routine call"],
  LE: ["less equal", "less than equal", "at most", "maximum compare"],
  LEQ: ["less equal", "less than equal", "at most", "maximum compare"],
  LES: ["less than", "below", "smaller", "under"],
  LIMIT: ["limit", "range check", "between", "clamp"],
  LIM: ["limit", "range check", "between", "window"],
  LT: ["less than", "below", "smaller", "under"],
  MEQ: ["masked equal", "masked compare", "compare with mask"],
  MID: ["middle string", "substring", "extract string"],
  MOD: ["modulo", "remainder", "division remainder"],
  MOVE: ["move", "copy value", "assign", "transfer"],
  MOV: ["move", "copy value", "assign", "transfer"],
  MUL: ["multiply", "times", "product"],
  MVM: ["masked move", "move with mask", "copy bits"],
  NE: ["not equal", "different", "not same"],
  NEG: ["negate", "negative", "change sign", "invert sign"],
  NEQ: ["not equal", "different", "not same"],
  NOP: ["no operation", "do nothing", "placeholder", "empty rung"],
  NOT: ["bitwise not", "invert bits", "complement"],
  ONS: ["one shot", "rising edge", "edge", "edge detect", "pulse", "single scan", "one scan"],
  OSF: ["one shot falling", "falling edge", "edge", "edge detect", "pulse", "single scan"],
  OSFI: ["falling edge input", "one shot falling", "edge detect", "pulse"],
  OSR: ["one shot rising", "rising edge", "edge", "edge detect", "pulse", "single scan"],
  OSRI: ["rising edge input", "one shot rising", "edge detect", "pulse"],
  OTE: ["coil", "output coil", "energize", "write bit", "turn on output"],
  OTL: ["latch", "set bit", "seal in", "hold output", "latched coil"],
  OTU: ["unlatch", "reset bit", "clear bit", "release latch"],
  PID: ["pid loop", "process control", "closed loop", "control loop"],
  RES: ["reset", "clear timer", "clear counter", "reset counter", "reset timer"],
  RET: ["return", "return from subroutine", "exit routine"],
  RTO: ["retentive timer", "timer", "accumulate time", "retained timer"],
  SBR: ["subroutine", "routine entry", "subroutine entry"],
  SQI: ["sequencer input", "sequence input"],
  SQL: ["sequencer load", "load sequence"],
  SQO: ["sequencer output", "sequence output"],
  SQRT: ["square root", "sqrt", "root"],
  SQR: ["square root", "sqrt", "root"],
  SSV: ["set system value", "write attribute", "set attribute"],
  SUB: ["subtract", "minus", "difference", "decrement"],
  SWPB: ["swap bytes", "byte swap", "endian"],
  TND: ["temporary end", "stop routine", "end scan"],
  TOF: ["off delay", "timer off", "delay off", "timer"],
  TON: ["on delay", "timer on", "delay on", "timer"],
  TONR: ["on delay reset", "timer on reset", "resettable timer"],
  TO_BCD: ["bcd convert", "binary coded decimal", "convert to bcd"],
  XIC: ["normally open", "examine closed", "contact", "if on", "bit true", "input on"],
  XIO: ["normally closed", "examine open", "contact", "if off", "bit false", "input off"],
  XOR: ["exclusive or", "bitwise xor", "logical xor"],
};

function expandInstructionKeywords(
  mnemonic: string,
  title: string,
  keywords: string[] = [],
  category = "Other",
  operands: string[] = [],
): string[] {
  const values = [
    ...keywords,
    ...splitSearchPhrases(title),
    ...splitSearchPhrases(category),
    ...operands.flatMap(splitSearchPhrases),
    ...(instructionKeywordAliases[mnemonic.toUpperCase()] ?? []),
  ];
  return Array.from(new Set(values.map(normalizeSearchText).filter(Boolean)));
}

function splitSearchPhrases(value: string): string[] {
  const normalized = normalizeSearchText(value);
  const words = normalized.split(" ").filter((word) => word.length > 1);
  const phrases = [normalized, ...words];
  for (let i = 0; i < words.length - 1; i += 1) {
    phrases.push(`${words[i]} ${words[i + 1]}`);
  }
  return phrases;
}

export const instructionCatalog: InstructionCatalogItem[] = [
  item("ALMD", "Digital Alarm", "Monitors a Boolean value and raises a digital alarm.", {
    category: "Alarm",
    operands: [
      "ALMD tag",
      "ProgAck",
      "ProgReset",
      "ProgDisable",
      "ProgEnable",
      "MinDurationPRE",
      "MinDurationACC",
    ],
    keywords: ["alarm", "ladder diagram", "function block", "structured text"],
  }),
  item("ALMA", "Analog Alarm", "Monitors an analog signal for level or rate alarms.", {
    category: "Alarm",
    operands: ["In", "ProgAckAll", "ProgDisable", "ProgEnable", "ALMA tag"],
    keywords: ["alarm"],
  }),
  item("LN", "Natural Log", "Calculates the natural logarithm of a source value.", {
    category: "Advanced Math",
    operands: ["Source", "Destination", "Dest"],
    keywords: [
      "advanced math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("LOG", "Log Base 10", "Calculates the base-10 logarithm of a source value.", {
    category: "Advanced Math",
    operands: ["Source", "Destination", "Dest"],
    keywords: [
      "advanced math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("EXPT", "X to the Power of Y", "Raises Source A to the power of Source B.", {
    category: "Advanced Math",
    operands: [
      "Source A",
      "Source B",
      "Dest",
      "Source A (top)",
      "Source B (bottom)",
      "Output Operand (Right Pin)",
    ],
    keywords: [
      "advanced math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("BSL", "Bit Shift Left", "Performs bit shift left logic.", {
    category: "Array (File)/Shift",
    operands: ["Array", "Control", "Source Bit", "Length"],
    keywords: ["array (file)/shift", "ladder diagram", "function block", "structured text"],
  }),
  item("BSR", "Bit Shift Right", "Performs bit shift right logic.", {
    category: "Array (File)/Shift",
    operands: ["Array", "Control", "Source Bit", "Length"],
    keywords: ["array (file)/shift", "ladder diagram", "function block", "structured text"],
  }),
  item("FFL", "FIFO Load", "Performs fifo load logic.", {
    category: "Array (File)/Shift",
    operands: ["Source", "FIFO", "Control", "Length", "Position"],
    keywords: ["array (file)/shift", "ladder diagram", "function block", "structured text"],
  }),
  item("FFU", "FIFO Unload", "Performs fifo unload logic.", {
    category: "Array (File)/Shift",
    operands: ["FIFO", "Destination", "Control", "Length", "Position"],
    keywords: ["array (file)/shift", "ladder diagram", "function block", "structured text"],
  }),
  item("LFL", "LIFO Load", "Performs lifo load logic.", {
    category: "Array (File)/Shift",
    operands: ["Source", "LIFO", "Control", "Length", "Position"],
    keywords: ["array (file)/shift", "ladder diagram", "function block", "structured text"],
  }),
  item("LFU", "LIFO Unload", "Performs lifo unload logic.", {
    category: "Array (File)/Shift",
    operands: ["LIFO", "Destination", "Control", "Length", "Position"],
    keywords: ["array (file)/shift", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "FAL",
    "File Arithmetic and Logic",
    "Runs arithmetic or logical expressions across array elements.",
    {
      category: "Array File/Misc.",
      operands: ["Control", "Length", "Position", "Mode", "Expression", "Destination"],
      keywords: ["array file/misc.", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "FSC",
    "File Search and Compare",
    "Searches array elements until a comparison expression is true.",
    {
      category: "Array File/Misc.",
      operands: ["Control", "Length", "Position", "Mode", "Expression"],
      keywords: ["array file/misc.", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "COP",
    "Copy File (COP), Synchronous Copy File",
    "The COP and CPS instructions copy the value(s) in the Source to the values in the Dest.",
    {
      category: "Array File/Misc.",
      operands: ["Source", "Dest", "Length"],
      keywords: ["array file/misc.", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "CPS",
    "Copy File (COP), Synchronous Copy File",
    "The COP and CPS instructions copy the value(s) in the Source to the values in the Dest.",
    {
      category: "Array File/Misc.",
      operands: ["Source", "Dest", "Length"],
      keywords: ["array file/misc.", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("FLL", "File Fill", "Fills a block of memory with the provided source value.", {
    category: "Array File/Misc.",
    operands: ["Source", "Destination", "Length"],
    keywords: ["array file/misc.", "ladder diagram", "function block", "structured text"],
  }),
  item("AVE", "File Average", "Performs file average logic.", {
    category: "Array File/Misc.",
    operands: ["Array Tag", "Dimension to vary", "Destination", "Control", "Length", "Position"],
    keywords: ["array file/misc.", "ladder diagram", "function block", "structured text"],
  }),
  item("SIZE", "Size In Elements", "Processes array data using size in elements.", {
    category: "Array File/Misc.",
    operands: [
      "Source",
      "Dimension to Vary",
      "For the size of:",
      "first dimension",
      "second dimension",
      "third dimension",
    ],
    keywords: ["array file/misc.", "ladder diagram", "function block", "structured text"],
  }),
  item("STD", "File Standard Deviation", "Performs file standard deviation logic.", {
    category: "Array File/Misc.",
    operands: ["Array", "Dimension to vary", "Destination", "Control", "Length", "Position"],
    keywords: ["array file/misc.", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "STOD",
    "String to DINT",
    "Converts the ASCII representation of an integer to an integer or REAL value.",
    {
      category: "ASCII Conversion",
      operands: ["Source", "Destination"],
      keywords: ["ascii conversion", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "STOR",
    "String to REAL",
    "Converts the ASCII representation of a floating-point value to a REAL value.",
    {
      category: "ASCII Conversion",
      operands: ["Source", "Destination"],
      keywords: ["ascii conversion", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("RTOS", "REAL to String", "Produces the ASCII representation of a REAL value.", {
    category: "ASCII Conversion",
    operands: ["Source", "Destination"],
    keywords: ["ascii conversion", "ladder diagram", "function block", "structured text"],
  }),
  item("DTOS", "DINT to String", "Produces the ASCII representation of a value.", {
    category: "ASCII Conversion",
    operands: ["Source", "Destination"],
    keywords: ["ascii conversion", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "LOWER",
    "Lower Case",
    "Converts the alphabetical characters in a string to lower case characters.",
    {
      category: "ASCII Conversion",
      operands: ["Source", "Destination"],
      keywords: ["ascii conversion", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "UPPER",
    "Upper Case",
    "Converts the alphabetical characters in a string to upper case characters.",
    {
      category: "ASCII Conversion",
      operands: ["Source", "Destination"],
      keywords: ["ascii conversion", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "ABL",
    "ASCII Test for Buffer Line",
    "Performs ascii test for buffer line on an ASCII serial port.",
    {
      category: "ASCII Serial Port",
      operands: ["Channel", "SerialPort Control", "Character Count"],
      keywords: ["ascii serial port", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("ACB", "ASCII Chars in Buffer", "Performs ascii chars in buffer on an ASCII serial port.", {
    category: "ASCII Serial Port",
    operands: ["Channel", "SerialPort Control", "Character Count"],
    keywords: ["ascii serial port", "ladder diagram", "function block", "structured text"],
  }),
  item("ACL", "ASCII Clear Buffer", "Performs ascii clear buffer on an ASCII serial port.", {
    category: "ASCII Serial Port",
    operands: ["Channel", "Clear Serial Port Read", "Clear Serial Port Write"],
    keywords: ["ascii serial port", "ladder diagram", "function block", "structured text"],
  }),
  item("AHL", "ASCII Handshake Lines", "Performs ascii handshake lines on an ASCII serial port.", {
    category: "ASCII Serial Port",
    operands: [
      "Channel",
      "ANDMask",
      "ORMask",
      "SerialPort Control",
      "Channel Status (Decimal)",
      "For the status of this control line:",
      "CTS",
      "RTS",
    ],
    keywords: ["ascii serial port", "ladder diagram", "function block", "structured text"],
  }),
  item("ARD", "ASCII Read", "Performs ascii read on an ASCII serial port.", {
    category: "ASCII Serial Port",
    operands: [
      "Channel",
      "Destination",
      "Serial Port Control",
      "Serial Port Control Length",
      "Characters Read",
    ],
    keywords: ["ascii serial port", "ladder diagram", "function block", "structured text"],
  }),
  item("ARL", "ASCII Read Line", "Performs ascii read line on an ASCII serial port.", {
    category: "ASCII Serial Port",
    operands: [
      "Channel",
      "Destination",
      "SerialPort Control",
      "Serial Port Control Length",
      "Characters Read",
    ],
    keywords: ["ascii serial port", "ladder diagram", "function block", "structured text"],
  }),
  item("AWA", "ASCII Write Append", "Performs ascii write append on an ASCII serial port.", {
    category: "ASCII Serial Port",
    operands: [
      "Channel",
      "Source",
      "Serial Port Control",
      "Serial Port Control Length",
      "Characters Sent",
    ],
    keywords: ["ascii serial port", "ladder diagram", "function block", "structured text"],
  }),
  item("AWT", "ASCII Write", "Performs ascii write on an ASCII serial port.", {
    category: "ASCII Serial Port",
    operands: [
      "Channel",
      "Source",
      "Serial Port Control",
      "Serial Port Control Length",
      "Characters Sent",
    ],
    keywords: ["ascii serial port", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "FIND",
    "Find String",
    "Locates the starting position of a specified string within another string.",
    {
      category: "ASCII String",
      operands: ["Source", "Search", "Start", "Result"],
      keywords: ["ascii string", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "INSERT",
    "Insert String",
    "INSERT instruction to add ASCII characters to a specified location within a string.",
    {
      category: "ASCII String",
      operands: ["Source A", "Source B", "Start", "Destination"],
      keywords: ["ascii string", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MID",
    "Middle String",
    "Copies a specified number of ASCII characters from a string and stores them in another string.",
    {
      category: "ASCII String",
      operands: ["Source", "Quantity", "Start", "Destination"],
      keywords: ["ascii string", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("CONCAT", "String Concatenate", "Adds ASCII characters to the end of a string.", {
    category: "ASCII String",
    operands: ["Source A", "Source B", "Destination"],
    keywords: ["ascii string", "ladder diagram", "function block", "structured text"],
  }),
  item("DELETE", "String Delete", "Removes ASCII characters from a string.", {
    category: "ASCII String",
    operands: ["Source", "Quantity", "Start", "Destination"],
    keywords: ["ascii string", "ladder diagram", "function block", "structured text"],
  }),
  item("XIC", "Examine If Closed", "Passes rung logic when the addressed bit is set.", {
    category: "Bit",
    operands: ["Data bit"],
    keywords: ["bit", "ladder diagram", "function block", "structured text"],
    kind: "inline",
  }),
  item("XIO", "Examine If Open", "Passes rung logic when the addressed bit is cleared.", {
    category: "Bit",
    operands: ["Data bit"],
    keywords: ["bit", "ladder diagram", "function block", "structured text"],
    kind: "inline",
  }),
  item("OTE", "Output Energize", "Writes rung-condition-out to the addressed output bit.", {
    category: "Bit",
    operands: ["Data bit"],
    keywords: ["bit", "ladder diagram", "function block", "structured text"],
    kind: "inline",
  }),
  item("OTL", "Output Latch", "Latches the addressed bit on when rung-condition-in is true.", {
    category: "Bit",
    operands: ["Data bit"],
    keywords: ["bit", "ladder diagram", "function block", "structured text"],
    kind: "inline",
  }),
  item("OTU", "Output Unlatch", "Unlatches the addressed bit when rung-condition-in is true.", {
    category: "Bit",
    operands: ["Data bit"],
    keywords: ["bit", "ladder diagram", "function block", "structured text"],
    kind: "inline",
  }),
  item(
    "ONS",
    "One Shot",
    "Passes true for one scan when rung-condition-in transitions from false to true.",
    {
      category: "Bit",
      operands: ["Storage bit"],
      keywords: ["bit", "ladder diagram", "function block", "structured text"],
      kind: "inline",
    },
  ),
  item(
    "OSR",
    "One Shot Rising",
    "Sets the output bit for one scan on a false-to-true transition.",
    {
      category: "Bit",
      operands: ["Storage Bit", "Output Bit"],
      keywords: ["bit", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "OSF",
    "One Shot Falling",
    "Sets the output bit for one scan on a true-to-false transition.",
    {
      category: "Bit",
      operands: ["Storage Bit", "Output Bit"],
      keywords: ["bit", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "OSRI",
    "One Shot Rising with Input",
    "Sets a one-shot output on a false-to-true input transition.",
    {
      category: "Bit",
      operands: ["OSRI tag"],
      keywords: ["bit", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "OSFI",
    "One Shot Falling with Input",
    "Sets a one-shot output on a true-to-false input transition.",
    {
      category: "Bit",
      operands: ["OSFI tag"],
      keywords: ["bit", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("CMP", "Compare", "Define the CMP expression using operators, tags, and immediate values.", {
    category: "Compare",
    operands: ["Expression"],
    keywords: ["compare", "ladder diagram", "function block", "structured text"],
  }),
  item("EQ", "Equal To", "Tests whether two values are equal.", {
    category: "Compare",
    operands: ["Source A", "Source B", "Dest", "SourceA (top)", "SourceB (bottom)"],
    keywords: [
      "compare",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item(
    "GE",
    "Greater Than or Equal To",
    "Tests whether Source A is greater than or equal to Source B.",
    {
      category: "Compare",
      operands: [
        "Source A",
        "Source B",
        "SourceA (top)",
        "SourceB (bottom)",
        "Output Operand (Right Pin)",
        "Dest",
      ],
      keywords: [
        "compare",
        "ladder diagram",
        "function block diagram",
        "fbd block",
        "fbd function",
        "structured text",
      ],
    },
  ),
  item("GT", "Greater Than", "Tests whether Source A is greater than Source B.", {
    category: "Compare",
    operands: [
      "Source A",
      "Source B",
      "SourceA (top)",
      "SourceB (bottom)",
      "Output Operand (Right Pin)",
      "Dest",
    ],
    keywords: [
      "compare",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("LE", "Less Than or Equal To", "Tests whether Source A is less than or equal to Source B.", {
    category: "Compare",
    operands: ["Source A", "Source B", "Dest", "SourceA (top)", "SourceB (bottom)"],
    keywords: [
      "compare",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("LT", "Less Than", "Tests whether Source A is less than Source B.", {
    category: "Compare",
    operands: [
      "Source A",
      "Source B",
      "SourceA (top)",
      "SourceB (bottom)",
      "Output Operand (Right Pin)",
      "Dest",
    ],
    keywords: [
      "compare",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("LIMIT", "Limit", "Limits an input value to a configured low-to-high range.", {
    category: "Compare",
    operands: ["Low Limit", "Test", "High Limit", "Dest"],
    keywords: [
      "compare",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item(
    "MEQ",
    "Mask Equal To",
    "Passes the Source and Compare values through a Mask and compares the results.",
    {
      category: "Compare",
      operands: ["Source", "Mask", "Compare", "Output Operand (Right Pin)", "Dest"],
      keywords: [
        "compare",
        "ladder diagram",
        "function block diagram",
        "fbd block",
        "fbd function",
        "structured text",
      ],
    },
  ),
  item("NE", "Not Equal To", "Tests whether two values are not equal.", {
    category: "Compare",
    operands: [
      "Source A",
      "Source B",
      "SourceA (top)",
      "SourceB (bottom)",
      "Output Operand (Right Pin)",
      "Dest",
    ],
    keywords: [
      "compare",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("CPT", "Compute", "Evaluates the expression and places the result in the Dest.", {
    category: "Compute/Math",
    operands: ["Dest", "Expression"],
    keywords: ["compute/math", "ladder diagram", "function block", "structured text"],
  }),
  item("ADD", "Add", "Adds Source A to Source B and stores the result.", {
    category: "Compute/Math",
    operands: ["SourceA", "SourceB", "Dest"],
    keywords: [
      "compute/math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("SUB", "Subtract", "Subtracts Source B from Source A and stores the result.", {
    category: "Compute/Math",
    operands: ["Source A", "Source B", "Dest"],
    keywords: [
      "compute/math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("MUL", "Multiply", "Multiplies Source A by Source B and stores the result.", {
    category: "Compute/Math",
    operands: ["Source A", "Source B", "Dest"],
    keywords: [
      "compute/math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("DIV", "Divide", "Divides Source A by Source B and stores the result.", {
    category: "Compute/Math",
    operands: ["SourceA", "SourceB", "Dest"],
    keywords: [
      "compute/math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("MOD", "Modulo", "Divides Source A by Source B and stores the remainder.", {
    category: "Compute/Math",
    operands: ["Source A", "Source B", "Dest"],
    keywords: [
      "compute/math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("SQRT", "Square Root", "Calculates the square root of a source value.", {
    category: "Compute/Math",
    operands: ["Source", "Dest"],
    keywords: [
      "compute/math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("NEG", "Negate", "And operator subtract the Source value from zero.", {
    category: "Compute/Math",
    operands: ["Source", "Dest"],
    keywords: [
      "compute/math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("ABS", "Absolute Value", "And operator take the absolute value of Source.", {
    category: "Compute/Math",
    operands: ["Source", "Dest"],
    keywords: [
      "compute/math",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item(
    "HMIBC",
    "HMI Button Control",
    "Lets PanelView operators trigger precise machine control actions.",
    { category: "Drives", keywords: ["drives"] },
  ),
  item("INTG", "Integrator", "Implements an integral operation.", {
    category: "Drives",
    operands: ["INTG tag"],
    keywords: ["drives", "ladder diagram", "function block", "structured text"],
  }),
  item("PI", "Proportional + Integral", "Provides two methods of operation.", {
    category: "Drives",
    operands: ["PI tag"],
    keywords: ["drives", "ladder diagram", "function block", "structured text"],
  }),
  item("PMUL", "Pulse Multiplier", "Converts position input changes into pulse output behavior.", {
    category: "Drives",
    operands: ["PMUL tag"],
    keywords: ["drives", "ladder diagram", "function block", "structured text"],
  }),
  item("SCRV", "S-Curve", "S-Curve performs a ramp function with an added jerk rate.", {
    category: "Drives",
    operands: ["SCRV tag"],
    keywords: ["drives", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "SOC",
    "Second-Order Controller",
    "Is designed for use in closed loop control systems in a similar manner to the PI instruction.",
    {
      category: "Drives",
      operands: ["SOC tag"],
      keywords: ["drives", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("UPDN", "Up/Down Accumulator", "Adds and subtracts two inputs into an accumulated value.", {
    category: "Drives",
    operands: ["UPDN tag"],
    keywords: ["drives", "ladder diagram", "function block", "structured text"],
  }),
  item("SDI", "Safe Direction", "Monitors or commands safe direction safety behavior.", {
    category: "Drive Safety",
    operands: [
      "Safety Control",
      "Restart Type",
      "Cold Start Type",
      "Operand",
      "Position Window",
      "Feedback SFX",
      "Positive Request",
      "Negative Request",
    ],
    keywords: [
      "drive safety",
      "ladder diagram",
      "function block",
      "structured text",
      "safe direction application",
    ],
  }),
  item(
    "SFX",
    "Safety Feedback Interface",
    "Monitors or commands safety feedback interface safety behavior.",
    {
      category: "Drive Safety",
      operands: [
        "Safety Control",
        "Time Unit",
        "Position Scaling",
        "Feedback Resolution",
        "Unwind",
        "Home Position",
        "Feedback Position",
        "Feedback Velocity",
      ],
      keywords: [
        "drive safety",
        "ladder diagram",
        "function block",
        "structured text",
        "safety feedback interface application",
      ],
    },
  ),
  item(
    "SLP",
    "Safely-Limited Position",
    "Monitors or commands safely-limited position safety behavior.",
    {
      category: "Drive Safety",
      operands: [
        "Safety Control",
        "Restart Type",
        "Cold Start Type",
        "Check Delay",
        "Operand",
        "Positive Travel Limit",
        "Negative Travel Limit",
        "Feedback SFX",
      ],
      keywords: [
        "drive safety",
        "ladder diagram",
        "function block",
        "structured text",
        "safely-limited position application",
      ],
    },
  ),
  item(
    "SLS",
    "Safely-Limited Speed",
    "Monitors or commands safely-limited speed safety behavior.",
    {
      category: "Drive Safety",
      operands: [
        "Request",
        "Active Limit",
        "Check Delay",
        "Feedback SFX",
        "Reset1",
        "Output 1 [O1]",
        "Reset Required [RR]",
        "Fault Present [FP]",
      ],
      keywords: [
        "drive safety",
        "ladder diagram",
        "function block",
        "structured text",
        "safely-limited speed application",
      ],
    },
  ),
  item("SOS", "Safe Operating Stop", "Monitors or commands safe operating stop safety behavior.", {
    category: "Drive Safety",
    operands: [
      "Safety Control",
      "Restart Type",
      "Cold Start Type",
      "Operand",
      "Mode",
      "Check Delay",
      "Standstill Speed",
      "Standstill Deadband",
    ],
    keywords: [
      "drive safety",
      "ladder diagram",
      "function block",
      "structured text",
      "safe operating stop application",
    ],
  }),
  item("SS1", "Safe Stop 1", "Monitors or commands safe stop 1 safety behavior.", {
    category: "Drive Safety",
    operands: [
      "Safety Control",
      "Restart Type",
      "Cold Start Type",
      "Operand",
      "Stop Monitor Delay",
      "Stop Delay",
      "Standstill Speed",
      "Decel Ref Speed",
    ],
    keywords: [
      "drive safety",
      "ladder diagram",
      "function block",
      "structured text",
      "safe stop 1 application",
    ],
  }),
  item("SS2", "Safe Stop 2", "Monitors or commands safe stop 2 safety behavior.", {
    category: "Drive Safety",
    operands: [
      "Safety Control",
      "Restart Type",
      "Cold Start Type",
      "Operand",
      "Stop Monitor Delay",
      "Stop Delay",
      "SS2 Standstill Speed",
      "Decel Ref Speed",
    ],
    keywords: [
      "drive safety",
      "ladder diagram",
      "function block",
      "structured text",
      "safe stop 2 application",
    ],
  }),
  item("SBC", "SBC", "Monitors or commands sbc safety behavior.", {
    category: "Drive Safety",
    operands: [
      "Safety Control",
      "Restart Type",
      "Brake Feedback Check Delay",
      "STO to SBC Delay",
      "Operand",
      "Brake Feedback 1",
      "Brake Feedback 2",
      "Input Status",
    ],
    keywords: [
      "drive safety",
      "ladder diagram",
      "function block",
      "structured text",
      "safe brake control application",
    ],
  }),
  item("PSC", "Phase State Complete", "Marks the current equipment phase state as complete.", {
    category: "Equipment Phase",
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item("PCMD", "Phase Command", "Sends a command to an equipment phase.", {
    category: "Equipment Phase",
    operands: ["Phase Name", "Command", "Result"],
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item("POVR", "Phase Override Command", "Sends an override command to an equipment phase.", {
    category: "Equipment Phase",
    operands: ["Phase Name", "Command", "Result"],
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item("PFL", "Phase Failure", "Sets an equipment phase failure code.", {
    category: "Equipment Phase",
    operands: ["Failure_Code"],
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item("PCLF", "Phase Clear Failure", "Clears an equipment phase failure.", {
    category: "Equipment Phase",
    operands: ["Phase Name"],
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item("PXRQ", "Phase External Request", "Handles an external request from a phase instruction.", {
    category: "Equipment Phase",
    operands: ["Phase Instruction", "External Request", "Data Value"],
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item("PRNP", "Phase New Parameters", "Signals that new phase parameters are available.", {
    category: "Equipment Phase",
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item("PPD", "Phase Paused", "Signals that an equipment phase is paused.", {
    category: "Equipment Phase",
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item("PATT", "Attach to Phase", "Attaches logic to an equipment phase.", {
    category: "Equipment Phase",
    operands: ["Phase Name", "Result"],
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item("PDET", "Detach from Phase", "Detaches logic from an equipment phase.", {
    category: "Equipment Phase",
    operands: ["Phase Name"],
    keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "SATT",
    "Attach to Equipment Sequence",
    "Controls or reports equipment phase attach to equipment sequence.",
    {
      category: "Equipment Phase",
      operands: ["Sequence Name", "Result"],
      keywords: ["equipment phase", "ladder diagram", "function block diagram", "structured text:"],
    },
  ),
  item(
    "SDET",
    "Detach from Equipment Sequence",
    "Controls or reports equipment phase detach from equipment sequence.",
    {
      category: "Equipment Phase",
      keywords: [
        "equipment phase",
        "supported operands",
        "arithmetic status flags and fault conditions",
        "instruction execution",
        "see also",
      ],
    },
  ),
  item(
    "SASI",
    "Equipment Sequence Assign Sequence Identifier",
    "Controls or reports equipment phase equipment sequence assign sequence identifier.",
    {
      category: "Equipment Phase",
      operands: ["Sequence Name", "Sequence Id", "Result"],
      keywords: ["equipment phase", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "SCLF",
    "Equipment Sequence Clear Failure",
    "Controls or reports equipment phase equipment sequence clear failure.",
    {
      category: "Equipment Phase",
      keywords: [
        "equipment phase",
        "supported operands",
        "arithmetic status flags and fault conditions",
        "instruction execution",
        "see also",
      ],
    },
  ),
  item(
    "SCMD",
    "Equipment Sequence command",
    "Controls or reports equipment phase equipment sequence command.",
    {
      category: "Equipment Phase",
      operands: ["Sequence Name", "Command", "Result"],
      keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "SOVR",
    "Equipment Sequence Override",
    "Controls or reports equipment phase equipment sequence override.",
    {
      category: "Equipment Phase",
      operands: ["Sequence Name", "Command", "Result"],
      keywords: ["equipment phase", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "DERV",
    "Derivative",
    "Calculates the amount of change of a signal over time in per-second units.",
    {
      category: "Filter",
      operands: ["DERV tag"],
      keywords: ["filter", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "HPF",
    "High Pass Filter",
    "Provides a filter to attenuate input frequencies that are below the cutoff frequency.",
    {
      category: "Filter",
      operands: ["HPF tag"],
      keywords: ["filter", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("LDL2", "Second-Order Lead Lag", "Provides a filter with a pole pair and a zero pair.", {
    category: "Filter",
    operands: ["LDL2 tag"],
    keywords: ["filter", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "LPF",
    "Low Pass Filter",
    "Provides a filter to attenuate input frequencies that are above the cutoff frequency.",
    {
      category: "Filter",
      operands: ["LPF tag"],
      keywords: ["filter", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "NTCH",
    "Notch Filter",
    "Provides a filter to attenuate input frequencies that are at the notch frequency.",
    {
      category: "Filter",
      operands: ["NTCH tag"],
      keywords: ["filter", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("FOR", "For", "Executes a routine repeatedly.", {
    category: "For Break",
    operands: ["Routine name", "Index", "Initial value", "Terminal value", "Step size"],
    keywords: ["for break", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "BRK",
    "Break",
    "Interrupts the execution of a routine that was called by a FOR instruction.",
    {
      category: "For Break",
      keywords: ["for break", "ladder diagram", "function block", "structured text", "description"],
    },
  ),
  item(
    "MSG",
    "Message",
    "Asynchronously reads or writes a block of data to another module on a network.",
    {
      category: "Input/Output",
      operands: ["Message"],
      keywords: ["input/output", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "GSV",
    "Get System Value (GSV) and Set System Value",
    "Performs get system value (gsv) and set system value logic.",
    {
      category: "Input/Output",
      operands: [
        "Class name",
        "Instance name",
        "Attribute name",
        "Destination (GSV)",
        "Source (SSV)",
      ],
      keywords: ["input/output", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "SSV",
    "Get System Value (GSV) and Set System Value",
    "Performs get system value (gsv) and set system value logic.",
    {
      category: "Input/Output",
      operands: [
        "Class name",
        "Instance name",
        "Attribute name",
        "Destination (GSV)",
        "Source (SSV)",
      ],
      keywords: ["input/output", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "IOT",
    "Immediate Output",
    "Immediately updates the specified output data (output tag of an I/O module or produced tag).",
    {
      category: "Input/Output",
      keywords: ["input/output", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("LV", "License Validation", "Performs license validation logic.", {
    category: "License",
    operands: ["Vendor Code", "Product Code"],
    keywords: ["license", "ladder diagram", "function block", "structured text"],
  }),
  item("TO_BCD", "Convert to BCD", "Converts values using convert to bcd.", {
    category: "Math Conversion",
    operands: ["Source", "Destination", "TO_BCD tag"],
    keywords: [
      "math conversion",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "structured text",
    ],
  }),
  item("BCD_TO", "Convert to Integer", "Converts values using convert to integer.", {
    category: "Math Conversion",
    operands: ["Source", "Destination", "BCD_TO tag"],
    keywords: [
      "math conversion",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "structured text",
    ],
  }),
  item("DEG", "Degrees", "Converts values using degrees.", {
    category: "Math Conversion",
    operands: ["Source", "Destination", "Dest"],
    keywords: [
      "math conversion",
      "ladder diagram",
      "function block diagram",
      "function block",
      "fbd function",
      "structured text",
    ],
  }),
  item("RAD", "Radian", "Converts values using radian.", {
    category: "Math Conversion",
    operands: ["Source", "Destination", "Dest"],
    keywords: [
      "math conversion",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("TRUNC", "Truncate", "Converts values using truncate.", {
    category: "Math Conversion",
    operands: ["Source", "Destination", "Output Operand (Right Pin)", "Dest"],
    keywords: [
      "math conversion",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item(
    "CPM",
    "Crankshaft Position Monitor",
    "Controls crankshaft position monitor metal-forming behavior.",
    {
      category: "Metal Form",
      operands: [
        "Slide Zone",
        "Bit 2",
        "0",
        "1",
        "Bits 3 through 31: Unused; Set to 0.",
        "Top Zone (TZ)",
        "Down Zone (DZ)",
        "Up Zone (UZ)",
      ],
      keywords: ["metal form", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "CBIM",
    "Clutch Brake Inch Mode",
    "Controls clutch brake inch mode metal-forming behavior.",
    {
      category: "Metal Form",
      keywords: ["metal form", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "CBSSM",
    "Clutch Brake Single Stroke Mode",
    "Controls clutch brake single stroke mode metal-forming behavior.",
    {
      category: "Metal Form",
      operands: [
        "Ack Type",
        "AUTOMATIC (1)",
        "MANUAL (0)",
        "Takeover Mode",
        "ENABLED (1)",
        "DISABLED (0)",
        "Operand",
        "Enable",
      ],
      keywords: ["metal form", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "CBCM",
    "Clutch Brake Continuous Mode",
    "Controls clutch brake continuous mode metal-forming behavior.",
    {
      category: "Metal Form",
      keywords: ["metal form", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("CSM", "CamShaft Monitor", "Controls camshaft monitor metal-forming behavior.", {
    category: "Metal Form",
    keywords: ["metal form", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "EPMS",
    "Eight Position Mode Selector",
    "Controls eight position mode selector metal-forming behavior.",
    {
      category: "Metal Form",
      keywords: ["metal form", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "AVC",
    "Auxiliary Valve Control",
    "Controls auxiliary valve control metal-forming behavior.",
    {
      category: "Metal Form",
      keywords: ["metal form", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MMVC",
    "Maintenance Manual Valve Control",
    "Controls maintenance manual valve control metal-forming behavior.",
    {
      category: "Metal Form",
      operands: [
        "Operand",
        "Enable",
        "Keyswitch",
        "Bottom",
        "Flywheel Stopped",
        "Safety Enable",
        "Actuate",
        "Input Status",
      ],
      keywords: ["metal form", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("MVC", "Main Valve Control", "Controls main valve control metal-forming behavior.", {
    category: "Metal Form",
    operands: [
      "Feedback Type",
      "Positive (1)",
      "Negative (0)",
      "Feedback Reaction Time",
      "Operand",
      "Actuate",
      "Feedback 1",
      "Feedback 2",
    ],
    keywords: ["metal form", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MAW",
    "Motion Arm Watch",
    "Motion Arm Watch arm motion module watch position event checking for the specified axis.",
    {
      category: "Motion Event",
      operands: [
        "Axis",
        "Motion Control",
        "Trigger Condition",
        "Position",
        "This Operand",
        "Enter as Text",
        "TriggerCondition",
      ],
      keywords: ["motion event", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MDW",
    "Motion Disarm Watch",
    "Motion Disarm Watch disarm watch-position event-checking for an axis.",
    {
      category: "Motion Event",
      operands: ["Axis", "Motion Control"],
      keywords: ["motion event", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MAR",
    "Motion Arm Registration",
    "Motion Arm Registration arm registration event checking for the specified axis.",
    {
      category: "Motion Event",
      operands: [
        "Axis",
        "Motion Control",
        "Trigger Condition",
        "Windowed Registration",
        "Minimum Position",
        "Maximum Position",
        "Input Number",
        "This Operand",
      ],
      keywords: ["motion event", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MDR",
    "Motion Disarm Registration",
    "Motion Disarm Registration disarm the specified motion module registration input event checking for the specified axis.",
    {
      category: "Motion Event",
      operands: ["Axis", "Motion Control", "Input Number"],
      keywords: ["motion event", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MAOC",
    "Motion Arm Output Cam",
    "Motion Arm Output Cam offers the functionality to set and reset output bits based on an axis position.",
    {
      category: "Motion Event",
      operands: [
        "Axis",
        "Execution Target",
        "Motion Control",
        "Output",
        "Input",
        "Output Cam",
        "Cam Start Position",
        "Cam End Position",
      ],
      keywords: ["motion event", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MDOC",
    "Motion Disarm Output Cam",
    "Motion Disarm Output Cam initiates the disarming of one or more Output Cams connected to the specified axis.",
    {
      category: "Motion Event",
      operands: ["Axis", "Execution Target", "Motion Control", "Disarm Type", "Enter as Text"],
      keywords: ["motion event", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("MGS", "Motion Group Stop", "Stops all motion in progress for a motion group.", {
    category: "Motion Group",
    operands: ["Group", "Motion Control", "Stop Mode", "This Operand", "Enter as Text", "StopMode"],
    keywords: ["motion group", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MGSD",
    "Motion Group Shutdown",
    "Motion Group Shutdown force all axes in the designated group into a Shutdown state.",
    {
      category: "Motion Group",
      operands: ["Group", "Motion Control"],
      keywords: ["motion group", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MGSR",
    "Motion Group Shutdown Reset",
    "Performs motion group shutdown reset motion control.",
    {
      category: "Motion Group",
      operands: ["Group", "Motion Control"],
      keywords: ["motion group", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MGSP",
    "Motion Group Strobe Position",
    "Performs motion group strobe position motion control.",
    {
      category: "Motion Group",
      operands: ["Group", "Motion Control"],
      keywords: ["motion group", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MAS",
    "Motion Axis Stop",
    "Motion Axis Stop stop a specific motion process on an axis or to stop the axis completely.",
    {
      category: "Motion Move",
      operands: [
        "Axis",
        "Motion Control",
        "Stop Type",
        "All motion in process for this axis.",
        "Only a certain type of motion but leave other motion processes running.",
        "Jog = 1",
        "Move = 2",
        "Gear = 3",
      ],
      keywords: ["motion move", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("MAH", "Motion Axis Home", "Motion Axis Home home an axis.", {
    category: "Motion Move",
    operands: ["Axis", "Motion Control"],
    keywords: ["motion move", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MAJ",
    "Motion Axis Jog",
    "Motion Axis Jog move an axis at a constant speed until you tell it to stop.",
    {
      category: "Motion Move",
      operands: [
        "Enter as Text",
        "Axis",
        "MotionControl",
        "Direction",
        "Speed",
        "SpeedUnits",
        "AccelRate",
        "AccelUnits",
      ],
      keywords: ["motion move", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("MAM", "Motion Axis Move", "Motion Axis Move move an axis to a specified position.", {
    category: "Motion Move",
    operands: [
      "Axis",
      "Motion Control",
      "Move type",
      "Move an axis to an absolute position",
      "Move an axis a specified distance from where it is now",
      "Move a Rotary axis to an absolute position in the shortest direction regardless of its current position",
      "Move a Rotary axis to an absolute position in the positive direction regardless of its current position",
      "Move a Rotary axis to an absolute position in the negative direction regardless of its current position",
    ],
    keywords: ["motion move", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MAG",
    "Motion Axis Gear",
    "Motion Axis Gear provides electronic gearing between any two axes in a specified direction and at a specified ratio.",
    {
      category: "Motion Move",
      operands: [
        "Slave Axis",
        "Master Axis",
        "Motion Control",
        "Direction",
        "Ratio",
        "Slave Counts",
        "Master Counts",
        "Master Reference",
      ],
      keywords: ["motion move", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("MCD", "Motion Change Dynamics", "Performs motion change dynamics motion control.", {
    category: "Motion Move",
    operands: [
      "Axis",
      "Motion Control",
      "Motion Type",
      "Change Speed",
      "Speed",
      "Change Accel",
      "Accel Rate",
      "Change Decel",
    ],
    keywords: ["motion move", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MRP",
    "Motion Redefine Position",
    "Motion Redefine Position change the command or actual position of an axis.",
    {
      category: "Motion Move",
      operands: [
        "Axis",
        "Motion Control",
        "Type",
        "Position Select",
        "Position",
        "This Operand",
        "Enter as Text",
        "PositionSelect",
      ],
      keywords: ["motion move", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCCP",
    "Motion Calculate Cam Profile",
    "Motion Calculate Cam Profile calculates a cam profile based on an array of cam points.",
    {
      category: "Motion Move",
      operands: [
        "Motion Control",
        "Cam",
        "Length",
        "Start Slope",
        "End Slope",
        "Cam Profile",
        "Source",
        "Destination",
      ],
      keywords: ["motion move", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MAPC",
    "Motion Axis Position Cam",
    "Motion Axis Position Cam provides electronic camming between any two axes according to the specified Cam Profile.",
    {
      category: "MCSV",
      operands: [
        "Slave Axis",
        "Master Axis",
        "Motion Control",
        "Direction",
        "Cam Profile",
        "Slave Scaling",
        "Master Scaling",
        "Execution Mode",
      ],
      keywords: ["mcsv", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("MATC", "Motion Axis Time Cam", "Performs motion axis time cam motion control.", {
    category: "MCSV",
    operands: [
      "Axis",
      "Motion Control",
      "Direction",
      "Cam Profile",
      "Distance Scaling",
      "Time Scaling",
      "Execution Mode",
      "Execution Schedule",
    ],
    keywords: ["mcsv", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MDAC",
    "Master Driven Axis Control",
    "Synchronizes one or more motion axes to a common master axis.",
    {
      category: "MCSV",
      operands: [
        "Slave Axis",
        "Master Axis",
        "Motion Control",
        "Motion Type",
        "Master Reference",
        "Source",
        "Destination",
        "Length",
      ],
      keywords: ["mcsv", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MDS",
    "Motion Drive Start",
    "Motion Drive Start activate the drive control loops for the specified axis and run the motor at the specified speed.",
    {
      category: "MDF",
      operands: ["Axis", "Motion Control", "Speed", "Speed Units"],
      keywords: ["mdf", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("MOVE", "Move", "Copies a source value into a destination.", {
    category: "Move/Logical",
    operands: ["Source", "Dest"],
    keywords: ["move/logical", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MVM",
    "Masked Move",
    "Copies the Source to a Destination and allows portions of the data to be masked.",
    {
      category: "Move/Logical",
      operands: ["Source", "Mask", "Dest"],
      keywords: ["move/logical", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "AND",
    "Bitwise And",
    "Performs a bitwise AND operation using the bits in Source A and Source B and places the result in Dest.",
    {
      category: "Move/Logical",
      operands: ["Source A", "Source B", "Dest"],
      keywords: [
        "move/logical",
        "ladder diagram",
        "function block diagram",
        "function block",
        "fbd function",
        "structured text",
      ],
    },
  ),
  item(
    "OR",
    "Bitwise Inclusive Or",
    "Performs a bitwise OR operation using the bits in Source A and Source B and places the result in Dest.",
    {
      category: "Move/Logical",
      operands: ["Source A", "Source B", "Dest"],
      keywords: [
        "move/logical",
        "ladder diagram",
        "function block diagram",
        "fbd block",
        "fbd function",
        "structured text",
      ],
    },
  ),
  item(
    "XOR",
    "Bitwise Exclusive Or",
    "Performs a bitwise XOR operation using the bits in Source A and Source B and places the result in Dest.",
    {
      category: "Move/Logical",
      operands: [
        "Source A",
        "Source B",
        "Dest",
        "SourceA (top)",
        "SourceB (bottom)",
        "Output Operand (Right Pin)",
      ],
      keywords: [
        "move/logical",
        "ladder diagram",
        "function block diagram",
        "function block",
        "fbd function",
        "structured text",
      ],
    },
  ),
  item(
    "NOT",
    "Bitwise Not",
    "Performs a bitwise inversion of the Source and places the result in Dest.",
    {
      category: "Move/Logical",
      operands: ["Source", "Dest"],
      keywords: [
        "move/logical",
        "ladder diagram",
        "function block diagram",
        "function block",
        "fbd function",
        "structured text",
      ],
    },
  ),
  item("SWPB", "Swap Byte", "Rearranges the order of the bytes of the Source.", {
    category: "Move/Logical",
    operands: ["Source", "Order Mode", "Dest"],
    keywords: ["move/logical", "ladder diagram", "function block", "structured text"],
  }),
  item("CLR", "Clear", "Clears all the bits of the Dest.", {
    category: "Move/Logical",
    operands: ["Dest"],
    keywords: ["move/logical", "ladder diagram", "function block", "structured text"],
  }),
  item("BTD", "Bit Field Distribute", "Copies selected source bits into a destination bit field.", {
    category: "Move/Logical",
    operands: ["Source", "Source bit", "Destination", "Destination bit", "Length"],
    keywords: ["move/logical", "ladder diagram", "function block", "structured text"],
  }),
  item("BTDT", "Bit Field Distribute with Target", "First copies the Target to the Destination.", {
    category: "MVMT",
    operands: ["BTDT tag"],
    keywords: ["mvmt", "ladder diagram", "function block", "structured text"],
  }),
  item("BAND", "Boolean AND", "Logically ANDs up to eight Boolean inputs.", {
    category: "MVMT",
    operands: ["BAND tag", "Out"],
    keywords: [
      "mvmt",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("BXOR", "Boolean Exclusive OR", "Performs an exclusive OR on two Boolean inputs.", {
    category: "MVMT",
    operands: ["BXOR tag", "Out"],
    keywords: [
      "mvmt",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("BNOT", "Boolean NOT", "Complements a Boolean input.", {
    category: "MVMT",
    operands: ["BNOT tag", "Out"],
    keywords: [
      "mvmt",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("BOR", "Boolean OR", "Logically ORs up to eight Boolean inputs.", {
    category: "MVMT",
    operands: ["BOR tag", "In1", "In2", "Output Operand (Right Pin)", "Out"],
    keywords: [
      "mvmt",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item(
    "DFF",
    "D Flip-Flop",
    "Sets the Q output to the state of the D input on a cleared to set transition of the Clock input.",
    {
      category: "MVMT",
      operands: ["DFF tag"],
      keywords: ["mvmt", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "JKFF",
    "JK Flip-Flop",
    "Complements the Q and QNot outputs when the Clock input transitions from cleared to set.",
    {
      category: "MVMT",
      operands: ["JKFF tag"],
      keywords: ["mvmt", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("RESD", "Reset Dominant", "Uses Set and Reset inputs to control latched outputs.", {
    category: "MVMT",
    operands: ["RESD tag"],
    keywords: ["mvmt", "ladder diagram", "function block", "structured text"],
  }),
  item("SETD", "Set Dominant", "Performs set dominant logic.", {
    category: "MVMT",
    operands: ["SETD tag"],
    keywords: ["mvmt", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MCLM",
    "Motion Coordinated Linear Move",
    "Starts a linear coordinated move for axes in a Cartesian coordinate system.",
    {
      category: "MCS",
      operands: [
        "Coordinate System",
        "Motion Control",
        "Move Type",
        "Position",
        "Speed",
        "Speed Units",
        "Accel Rate",
        "Accel Units",
      ],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCCM",
    "Motion Coordinated Circular Move",
    "Starts a 2D or 3D circular coordinated move for axes in a Cartesian coordinate system.",
    {
      category: "MCS",
      operands: [
        "Coordinate System",
        "Motion Control",
        "Move Type",
        "Position",
        "Circle Type",
        "Via/Center/Radius",
        "Direction",
        "0 = CW",
      ],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCCD",
    "Motion Coordinated Change Dynamics",
    "Motion Coordinated Change Dynamics starts a change in the path dynamics of the specified coordinate system.",
    {
      category: "MCS",
      operands: [
        "Coordinate System",
        "Motion Control",
        "Motion Type",
        "Change Speed",
        "Speed",
        "Speed Units",
        "Change Accel",
        "Accel Rate",
      ],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCSD",
    "Motion Coordinated Shutdown",
    "Motion Coordinated Shutdown perform a controlled shutdown of all the axes in the named coordinate system.",
    {
      category: "MCS",
      operands: ["Coordinate System", "Motion Control"],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCSR",
    "Motion Coordinated Shutdown Reset",
    "Motion Coordinated Shutdown Reset reset all axes in a coordinate system.",
    {
      category: "MCS",
      operands: ["Coordinate System", "Motion Control"],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCT",
    "Motion Coordinated Transform",
    "Performs motion coordinated transform control for a configured axis or coordinate system.",
    {
      category: "MCS",
      operands: [
        "Source System",
        "Target System",
        "Motion Control",
        "Orientation",
        "If",
        "No",
        "Yes",
        "Use an array of three REALs even if a coordinate system has only one or two axes.",
      ],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCTP",
    "Motion Calculate Transform Position",
    "Performs motion calculate transform position control for a configured axis or coordinate system.",
    {
      category: "MCS",
      operands: [
        "Source System",
        "Target System",
        "Motion Control",
        "Orientation",
        "Operand",
        "Transform Direction",
        "All",
        "Cartesian Delta 2D Delta 3D SCARA Delta",
      ],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MDCC",
    "Master Driven Coordinated Control",
    "Master Driven Coordinated Control defines a Master:Slave relationship between a Master Axis and a Slave Coordinate System.",
    {
      category: "MCS",
      operands: [
        "Slave System",
        "Master Axis",
        "Motion Control",
        "Master Reference",
        "Nominal Master Velocity",
      ],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCTPO",
    "Motion Calculate Transform Position with Orientation",
    "MCTPO instruction to: This is a transitional instruction.",
    {
      category: "MCS",
      operands: ["Cartesian System", "Robot System", "Motion Control", "Work Frame", "Tool Frame"],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCPM",
    "Motion Coordinated Path Move",
    "Performs motion coordinated path move motion control.",
    {
      category: "MCS",
      operands: [
        "Coordinate System",
        "Motion Control",
        "Path",
        "Length",
        "Dynamics",
        "Lock Position",
        "Lock Direction",
        "Interpolation Type",
      ],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MCTO",
    "Motion Coordinated Transform with Orientation",
    "Performs motion coordinated transform with orientation motion control.",
    {
      category: "MCS",
      operands: ["Cartesian System", "Robot System", "Motion Control", "Work Frame", "Tool Frame"],
      keywords: ["mcs", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("PAH", "Process Analog HART", "Adds HART diagnostic data to an analog device.", {
    category: "PlantPAx",
    operands: [
      "PlantPAx ControlPlantPAx Control",
      "Ref_HARTData",
      "Ref_DiagTable",
      "Ref_UnitsTable",
    ],
    keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
  }),
  item(
    "PAI",
    "Process Analog Input",
    "Process Analog Input monitors an analog input and checks for alarm conditions.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control", "BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PAID",
    "Process Dual Sensor Analog Input",
    "Monitors one analog value using two sensor inputs.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control", "BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PAIM",
    "Process Multi Sensor Analog Input",
    "Monitors one analog value using multiple sensor inputs.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control", "BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PAO",
    "Process Analog Output",
    "Process Analog Output drives an analog output and checks for alarm conditions.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control", "BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PBL",
    "Process Boolean Logic",
    "Process Boolean Logic with Snapshot executes up to eight gates of configurable Boolean logic.",
    {
      category: "PlantPAx",
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PCMDSRC",
    "Process Command Source",
    "Process Command Source selects the command source for a device.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PD4SD",
    "Process Discrete 2-, 3-, or 4-State Device",
    "Controls and monitors a 2-, 3-, or 4-state device.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control", "BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item("PDBC", "Process Deadband Controller", "Provides PlantPAx deadband controller logic.", {
    category: "PlantPAx",
    operands: ["PlantPAx Control", "BusObj"],
    keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
  }),
  item(
    "PDI",
    "Process Discrete Input",
    "Process Discrete Input monitors a discrete (true or false) input, and checks for alarm conditions.",
    {
      category: "PlantPAx",
      operands: ["BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item("PDO", "Process Discrete Output", "Drives and monitors a discrete output device.", {
    category: "PlantPAx",
    operands: ["PlantPAx Control", "BusObj"],
    keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
  }),
  item(
    "PDOSE",
    "Process Dosing",
    "Process Dosing controls an ingredient addition that uses a flow meter to measure the quantity of ingredient added.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control", "Inp_QtyPV", "Inp_RatePV", "BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PFO",
    "Process Analog Fanout",
    "Analog Fanout sends one primary analog output signal to multiple secondary users or devices.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PHLS",
    "Process High or Low Selector",
    "Process High or Low Selector selects the highest or the lowest of up to six incoming controlled variables (CVs).",
    {
      category: "PlantPAx",
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item("PINTLK", "Process Interlocks", "Provides PlantPAx process interlocks control.", {
    category: "PlantPAx",
    keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
  }),
  item(
    "PLLS",
    "Process Lead Lag Standby Motor Group",
    "Coordinates a lead-lag group of standby motors.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control", "Ref_Motors", "BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item("PMTR", "Process Motor", "Controls and monitors a process motor.", {
    category: "PlantPAx",
    operands: [
      "PlantPAx Control",
      "Ref_Ctrl_Set",
      "Ref_Ctrl_Cmd",
      "Ref_Ctrl_Sts",
      "BusObj",
      "Ref_FaultCodeList",
    ],
    keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
  }),
  item(
    "PNPOS",
    "Process n-Position Device",
    "Process n-Position Device controls and monitors feedback from a circular or linear discrete device with up to 30 positions.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx ControlPlantPAx Control", "BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PPERM",
    "Process Permissives",
    "Process Permissives collects, or sums up, the permissive conditions that allow a piece of equipment to energize.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PPID",
    "Process Proportional + Integral + Derivative",
    "Runs PID control for a process variable and setpoint.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control", "BusObj"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PPTC",
    "Process Pressure/Temperature Compensated Flow",
    "Calculates compensated flow from pressure and temperature inputs.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PRI",
    "Process Restart Inhibit",
    "Process Restart Inhibit instruction for Large Motor prevent large motors from starting repeatedly.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PRT",
    "Process Run Time and Start Counter",
    "Process Run Time and Start Counter records the total run time and number of instances the motor or other equipment starts.",
    {
      category: "PlantPAx",
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PTST",
    "Process Tank Strapping Table",
    "Provides PlantPAx process tank strapping table control.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control", "Cfg_CalTbl"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item("PVLV", "Process Valve", "Controls and monitors process valve operation.", {
    category: "PlantPAx",
    operands: ["PlantPAx ControlPlantPAx Control", "BusObj"],
    keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
  }),
  item("PVLVMP", "Process Mix Proof Valve", "Provides PlantPAx process mix proof valve control.", {
    category: "PlantPAx",
    operands: ["PlantPAx Control", "BusObj"],
    keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
  }),
  item(
    "PVLVS",
    "Process Valve Statistics",
    "Tracks valve stroke times and counts for diagnostics.",
    {
      category: "PlantPAx",
      operands: ["PlantPAx Control"],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "PVSD",
    "Process Variable Speed Drive",
    "Process Variable Speed Drive monitors and controls a variable speed motor using an AC (variable frequency) or DC drive.",
    {
      category: "PlantPAx",
      operands: [
        "PlantPAx Control",
        "Ref_Ctrl_Set",
        "Ref_Ctrl_Cmd",
        "Ref_Ctrl_Sts",
        "BusObj",
        "Ref_FaultCodeList",
      ],
      keywords: ["plantpax", "ladder diagram", "function block diagram", "structured text"],
    },
  ),
  item(
    "JMP",
    "Jump to Label (JMP) and Label",
    "The JMP and LBL instructions skip portions of ladder logic.",
    {
      category: "Program Control",
      operands: ["JMP instruction", "Label name", "LBL instruction"],
      keywords: ["program control", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "LBL",
    "Jump to Label (JMP) and Label",
    "The JMP and LBL instructions skip portions of ladder logic.",
    {
      category: "Program Control",
      operands: ["JMP instruction", "Label name", "LBL instruction"],
      keywords: ["program control", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "JSR",
    "Jump to Subroutine (JSR), Subroutine (SBR), and Return",
    "Invokes another routine.",
    {
      category: "Program Control",
      operands: ["Routine Name", "Input Par", "Return Par", "Operand"],
      keywords: [
        "program control",
        "ladder diagram",
        "function block",
        "sequential function chart",
        "structured text",
      ],
    },
  ),
  item("JXR", "Jump to External Routine", "Executes an external routine.", {
    category: "Program Control",
    operands: [
      "External routine name",
      "External routine control",
      "Parameter",
      "Return parameter",
    ],
    keywords: ["program control", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "RET",
    "Jump to Subroutine (JSR), Subroutine (SBR), and Return",
    "Invokes another routine.",
    {
      category: "Program Control",
      operands: ["Routine Name", "Input Par", "Return Par", "Operand"],
      keywords: [
        "program control",
        "ladder diagram",
        "function block",
        "sequential function chart",
        "structured text",
      ],
    },
  ),
  item(
    "SBR",
    "Jump to Subroutine (JSR), Subroutine (SBR), and Return",
    "Invokes another routine.",
    {
      category: "Program Control",
      operands: ["Routine Name", "Input Par", "Return Par", "Operand"],
      keywords: [
        "program control",
        "ladder diagram",
        "function block",
        "sequential function chart",
        "structured text",
      ],
    },
  ),
  item("TND", "Temporary End", "Conditionally ends a routine.", {
    category: "Program Control",
    keywords: ["program control", "ladder diagram", "function block", "structured text"],
  }),
  item("MCR", "Master Control Reset", "Performs master control reset logic.", {
    category: "Program Control",
    keywords: ["program control", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "UID",
    "User Interrupt Disable (UID)/User Interrupt Enable",
    "Disables user interrupts around critical ladder logic.",
    {
      category: "Program Control",
      keywords: ["program control", "ladder diagrams", "function block", "structured text"],
    },
  ),
  item(
    "UIE",
    "User Interrupt Disable (UID)/User Interrupt Enable",
    "Re-enables user interrupts after critical ladder logic.",
    {
      category: "Program Control",
      keywords: ["program control", "ladder diagrams", "function block", "structured text"],
    },
  ),
  item("SFR", "Reset SFC", "Resets the execution of an SFC routine at a specified step.", {
    category: "Program Control",
    operands: ["SFCRoutineName", "StepName"],
    keywords: ["program control", "ladder diagram", "function block", "structured text"],
  }),
  item("SFP", "Pause SFC", "Pauses an SFC routine.", {
    category: "Program Control",
    operands: ["SFCRoutineName", "TargetState"],
    keywords: ["program control", "ladder diagram", "function block", "structured text"],
  }),
  item("EVENT", "Trigger Event Task", "Triggers one execution of an event task.", {
    category: "Program Control",
    operands: ["Task"],
    keywords: ["program control", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "AFI",
    "Always False",
    "Forces rung-condition-out false, commonly used to temporarily disable logic.",
    {
      category: "Program Control",
      keywords: ["program control", "ladder diagram", "function block", "structured text"],
      kind: "inline",
    },
  ),
  item("EOT", "End of Transition", "Is used to set the state of a transition.", {
    category: "Program Control",
    operands: ["State Bit"],
    keywords: ["program control", "ladder diagram", "function block", "structured text"],
    kind: "inline",
  }),
  item("NOP", "No Operation", "Performs no operation and acts as a rung placeholder.", {
    category: "Program Control",
    keywords: ["program control", "ladder diagram", "function block", "structured text"],
    kind: "inline",
  }),
  item(
    "DCA",
    "Dual Channel Analog Input",
    "Handles dual-channel analog input comparison and discrepancy checking.",
    {
      category: "CROUT",
      keywords: ["crout", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "DCAF",
    "Dual Channel Analog Input Float",
    "Handles floating-point dual-channel analog input comparison and discrepancy checking.",
    {
      category: "CROUT",
      keywords: ["crout", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("ESEL", "Enhanced Select", "Enhanced Select lets you select one of as many as six inputs.", {
    category: "Select/Limit",
    operands: ["ESEL tag"],
    keywords: ["select/limit", "ladder diagram", "function block", "structured text"],
  }),
  item("HLL", "High/Low Limit", "High/Low Limit limits an analog input between two values.", {
    category: "Select/Limit",
    operands: ["HLL tag"],
    keywords: ["select/limit", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MUX",
    "Multiplexer",
    "Multiplexer selects one of eight inputs based on the selector input.",
    {
      category: "Select/Limit",
      operands: ["Block tag"],
      keywords: ["select/limit", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("RLIM", "Rate Limiter", "Rate Limiter limits the amount of change of a signal over time.", {
    category: "Select/Limit",
    operands: ["RLIM tag"],
    keywords: ["select/limit", "ladder diagram", "function block", "structured text"],
  }),
  item("SEL", "Select", "Select uses a digital input to select one of two inputs.", {
    category: "Select/Limit",
    operands: ["SEL tag"],
    keywords: ["select/limit", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "SNEG",
    "Selected Negate",
    "Selected Negate uses a digital input to select between the input value and the negative of the input value.",
    {
      category: "Select/Limit",
      operands: ["SNEG tag"],
      keywords: ["select/limit", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "SSUM",
    "Selected Summer",
    "Selected Summer uses Boolean inputs to select real inputs to be algebraically summed.",
    {
      category: "Select/Limit",
      operands: ["SSUM tag"],
      keywords: ["select/limit", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "SQI",
    "Sequencer Input",
    "Detects when a step is complete in a sequence pair of SQO/SQI instructions.",
    {
      category: "Sequencer",
      keywords: ["sequencer", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "SQO",
    "Sequencer Output",
    "Sets output conditions for the next step of a sequence pair of SQO/SQI instructions.",
    {
      category: "Sequencer",
      keywords: ["sequencer", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("SQL", "Sequencer Load", "Loads the source operand value into the sequencer array.", {
    category: "Sequencer",
    keywords: ["sequencer", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "FBC",
    "File Bit Comparison",
    "Compares bits in a Source array with bits in a Reference array.",
    {
      category: "Special",
      operands: [
        "Source",
        "Reference",
        "Result",
        "Cmp. Control",
        "Length",
        "Position",
        "Result control",
      ],
      keywords: ["special", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "DDT",
    "Diagnostic Detect",
    "Compares bits in a Source array with bits in a Reference array to find mismatch bit.",
    {
      category: "Special",
      operands: [
        "Source",
        "Reference",
        "Result",
        "Cmp. Control",
        "Length",
        "Position",
        "Result control",
      ],
      keywords: ["special", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "DTR",
    "Data Transition",
    "Passes the Source value through a Mask and compares the result with the Reference value.",
    {
      category: "Special",
      operands: ["Source", "Mask", "Reference"],
      keywords: ["special", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("PID", "Proportional Integral Derivative", "Controls a process variable.", {
    category: "Special",
    operands: [
      "Process variable",
      "INT",
      "DINT",
      "REAL",
      "Tieback",
      "Control variable",
      "PID master loop",
      "PID tag for the master PID",
    ],
    keywords: ["special", "ladder diagram", "function block", "structured text"],
  }),
  item(
    "MAVE",
    "Moving Average",
    "Moving Average calculates a time average value for the In signal.",
    {
      category: "Statistical",
      operands: ["MAVE tag", "storage", "weight"],
      keywords: ["statistical", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MAXC",
    "Maximum Capture",
    "Maximum Capture retains the maximum value of the input over time and allows the user to re-establish a maximum as needed.",
    {
      category: "Statistical",
      operands: ["MAXC tag"],
      keywords: ["statistical", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MINC",
    "Minimum Capture",
    "Minimum Capture retains the minimum value of the input over time and allows the user to re-establish a minimum as needed.",
    {
      category: "Statistical",
      operands: ["MINC tag"],
      keywords: ["statistical", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "MSTD",
    "Moving Standard Deviation",
    "Moving Standard Deviation calculates a moving standard deviation and average for the In signal.",
    {
      category: "Statistical",
      operands: ["block tag", "StorageArray"],
      keywords: ["statistical", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "TON",
    "Timer On Delay",
    "Times while rung-condition-in is true and sets done after the preset.",
    {
      category: "Timer/Counter",
      operands: ["Timer", "Preset", "Accum"],
      keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "TOF",
    "Timer Off Delay",
    "Keeps done true for a preset delay after rung-condition-in turns false.",
    {
      category: "Timer/Counter",
      operands: ["Timer", "Preset", "Accum"],
      keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("RTO", "Retentive Timer On", "Accumulates time while enabled until reset.", {
    category: "Timer/Counter",
    operands: ["Timer", "Preset", "Accum"],
    keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
  }),
  item("CTU", "Count Up", "Counts false-to-true transitions upward.", {
    category: "Timer/Counter",
    operands: ["Counter", "Preset", "Accum"],
    keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
  }),
  item("CTD", "Count Down", "Counts false-to-true transitions downward.", {
    category: "Timer/Counter",
    operands: ["Counter", "Preset", "Accum"],
    keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
  }),
  item("RES", "Reset", "Resets a timer, counter, or control structure.", {
    category: "Timer/Counter",
    operands: ["Structure"],
    keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
    kind: "inline",
  }),
  item(
    "TONR",
    "Timer On Delay with Reset",
    "Is a non-retentive timer that accumulates time when TimerEnable is set.",
    {
      category: "Timer/Counter",
      operands: ["TONR tag"],
      keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "TOFR",
    "Timer Off Delay with Reset",
    "Is a non-retentive timer that accumulates time when TimerEnable is cleared.",
    {
      category: "Timer/Counter",
      operands: ["TOFR tag"],
      keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
    },
  ),
  item(
    "RTOR",
    "Retentive Timer On with Reset",
    "Is a retentive timer that accumulates time when TimerEnable is set.",
    {
      category: "Timer/Counter",
      operands: ["RTOR tag"],
      keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
    },
  ),
  item("CTUD", "Count Up/Down", "Counts up by one when CUEnable transitions from clear to set.", {
    category: "Timer/Counter",
    operands: ["CTUD tag"],
    keywords: ["timer/counter", "ladder diagram", "function block", "structured text"],
  }),
  item("SIN", "Sine", "Calculates the sine of a source value.", {
    category: "Trigonometric",
    operands: ["Source", "Destination", "SIN tag", "Dest"],
    keywords: [
      "trigonometric",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("ATAN", "Arc Tangent", "Calculates the arctangent of a source value.", {
    category: "Trigonometric",
    operands: ["Source", "Destination", "ATAN tag", "Dest"],
    keywords: [
      "trigonometric",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("COS", "Cosine", "Calculates the cosine of a source value.", {
    category: "Trigonometric",
    operands: ["Source", "Destination", "COS tag", "Dest"],
    keywords: [
      "trigonometric",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("TAN", "Tangent", "Calculates the tangent of a source value.", {
    category: "Trigonometric",
    operands: ["Source", "Destination", "TAN tag", "est"],
    keywords: [
      "trigonometric",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("ASIN", "Arc Sine", "Calculates the arcsine of a source value.", {
    category: "Trigonometric",
    operands: ["Source", "Destination", "Dest"],
    keywords: [
      "trigonometric",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),
  item("ACOS", "Arc Cosine", "Calculates the arccosine of a source value.", {
    category: "Trigonometric",
    operands: ["Source", "Destination", "Output Operand (Right Pin)", "Dest"],
    keywords: [
      "trigonometric",
      "ladder diagram",
      "function block diagram",
      "fbd block",
      "fbd function",
      "structured text",
    ],
  }),

  // Common ladder mnemonic aliases retained for existing routines and imports.
  item("EQU", "Equal", "Tests whether two values are equal.", {
    category: "Compare",
    operands: ["SourceA", "SourceB"],
    keywords: ["eq", "compare", "equals"],
  }),
  item("NEQ", "Not Equal", "Tests whether two values are not equal.", {
    category: "Compare",
    operands: ["SourceA", "SourceB"],
    keywords: ["ne", "compare", "not equal"],
  }),
  item("GRT", "Greater Than", "Tests whether Source A is greater than Source B.", {
    category: "Compare",
    operands: ["SourceA", "SourceB"],
    keywords: ["gt", "compare", "greater"],
  }),
  item("GEQ", "Greater Or Equal", "Tests whether Source A is greater than or equal to Source B.", {
    category: "Compare",
    operands: ["SourceA", "SourceB"],
    keywords: ["ge", "compare", "greater equal"],
  }),
  item("LES", "Less Than", "Tests whether Source A is less than Source B.", {
    category: "Compare",
    operands: ["SourceA", "SourceB"],
    keywords: ["lt", "compare", "less"],
  }),
  item("LEQ", "Less Or Equal", "Tests whether Source A is less than or equal to Source B.", {
    category: "Compare",
    operands: ["SourceA", "SourceB"],
    keywords: ["le", "compare", "less equal"],
  }),
  item("LIM", "Limit Test", "Tests whether a value is within a low-to-high range.", {
    category: "Compare",
    operands: ["Low", "Test", "High"],
    keywords: ["limit", "range", "between"],
  }),
  item("MOV", "Move", "Copies a source value into a destination.", {
    category: "Move/Logical",
    operands: ["Source", "Dest"],
    keywords: ["move", "copy", "transfer"],
  }),
  item("SQR", "Square Root", "Calculates the square root of a source value.", {
    category: "Compute/Math",
    operands: ["Source", "Dest"],
    keywords: ["sqrt", "root"],
  }),
];

export function aoiToCatalogItem(aoi: AoiNode): AoiCatalogItem {
  const params = aoi.parameters.filter(isAoiCallArgument).map((p) => p.name);
  return {
    mnemonic: aoi.name,
    title: aoi.name,
    description: `AOI with ${params.length} parameter${params.length === 1 ? "" : "s"}.`,
    keywords: ["aoi", "add-on", "custom", "function block", aoi.name.toLowerCase()],
    operands: ["Instance", ...params],
    category: "AOI",
    kind: "aoi",
    aoiId: aoi.id,
    parameterNames: params,
  };
}

export function aoiOperandLabels(aoi: AoiNode): string[] {
  return [aoi.name, ...aoi.parameters.filter(isAoiCallArgument).map((p) => p.name)];
}

export function aoiOperandMetadata(aoi: AoiNode): OperandMetadata[] {
  return [
    { label: aoi.name, usage: "inout" },
    ...aoi.parameters.filter(isAoiCallArgument).map((parameter) => ({
      label: parameter.name,
      usage: aoiOperandUsage(parameter.usage),
    })),
  ];
}

export function aoiOutputOperandMetadata(aoi: AoiNode): OperandMetadata[] {
  return aoi.parameters
    .filter(isAoiOutputParameter)
    .map((parameter) => ({ label: parameter.name, usage: "output" }));
}

function isBindableAoiCatalogOperand(parameter: AoiNode["parameters"][number]): boolean {
  const name = parameter.name.toLowerCase();
  if (name === "enablein" || name === "enableout") return false;
  const usage = parameter.usage?.toLowerCase();
  if (
    usage !== "output" &&
    usage !== "inout" &&
    (parameter.visible?.toLowerCase() === "false" || parameter.visible?.toLowerCase() === "no")
  )
    return false;
  return true;
}

function isAoiCallArgument(parameter: AoiNode["parameters"][number]): boolean {
  return isBindableAoiCatalogOperand(parameter) && parameter.usage?.toLowerCase() !== "output";
}

function isAoiOutputParameter(parameter: AoiNode["parameters"][number]): boolean {
  return isBindableAoiCatalogOperand(parameter) && parameter.usage?.toLowerCase() === "output";
}

function aoiOperandUsage(usage: string | undefined): OperandUsage {
  const normalized = usage?.toLowerCase();
  if (normalized === "output") return "output";
  if (normalized === "inout") return "inout";
  return "input";
}

export function createInstructionSegment(item: InstructionCatalogItem): {
  kind: "instruction";
  mnemonic: string;
  operands: string[];
} {
  return {
    kind: "instruction",
    mnemonic: item.mnemonic,
    operands: [...item.operands],
  };
}

export function instructionItemFromSource(
  source: string,
  items: InstructionCatalogItem[] = instructionCatalog,
): InstructionCatalogItem | undefined {
  const normalizedSource = source.trim().replace(/;+$/, "").trim();
  if (!normalizedSource) return undefined;

  const [segment, ...extraSegments] = parseRailSegments(normalizedSource);
  if (!segment || extraSegments.length > 0 || segment.kind !== "instruction") return undefined;

  const catalogItem = items.find((item) => item.mnemonic.toUpperCase() === segment.mnemonic);
  if (catalogItem) {
    return {
      ...catalogItem,
      operands: [...segment.operands],
    };
  }

  return {
    mnemonic: segment.mnemonic,
    title: segment.mnemonic,
    description: "Create custom instruction from pasted source.",
    keywords: ["custom", "pasted", "source"],
    operands: [...segment.operands],
    category: "Other",
    kind: "custom",
  };
}

export function searchInstructionCatalog(
  query: string,
  items: InstructionCatalogItem[] = instructionCatalog,
): InstructionCatalogItem[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return items;

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  return items
    .map((item, index) => ({ item, index, score: scoreInstruction(item, normalizedQuery, tokens) }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ item }) => item);
}

function scoreInstruction(item: InstructionCatalogItem, query: string, tokens: string[]): number {
  const mnemonic = item.mnemonic.toLowerCase();
  const title = normalizeSearchText(item.title);
  const description = normalizeSearchText(item.description);
  const keywords = item.keywords.map(normalizeSearchText);
  const operands = item.operands.map(normalizeSearchText);
  const category = normalizeSearchText(item.category);
  const aliases = (instructionKeywordAliases[item.mnemonic.toUpperCase()] ?? []).map(
    normalizeSearchText,
  );
  const haystack = [mnemonic, title, description, category, ...keywords, ...operands].join(" ");

  if (mnemonic === query) return 120;
  if (mnemonic.startsWith(query)) return 105;
  if (aliases.some((alias) => alias === query)) return 98;
  if (keywords.some((keyword) => keyword === query)) return 92;
  if (title === query) return 86;
  if (operands.some((operand) => operand === query)) return 82;
  if (category === query) return 78;
  if (keywords.some((keyword) => keyword.includes(query))) return 72;
  if (title.includes(query)) return 64;
  if (operands.some((operand) => operand.includes(query))) return 58;
  if (description.includes(query)) return 48;
  if (category.includes(query)) return 40;
  if (tokens.every((token) => haystack.includes(token))) return 28 + tokens.length * 2;
  return 0;
}

function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

export function getCategoryOrder(category: string): number {
  const index = categories.indexOf(category as InstructionCategory);
  return index >= 0 ? index : 999;
}

export function sortInstructionCategoriesForQuery<T extends { category: string }>(
  categoryNames: string[],
  rankedItems: T[],
  query: string,
): string[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) {
    return [...categoryNames].sort((a, b) => getCategoryOrder(a) - getCategoryOrder(b));
  }

  const categoryRank = new Map<string, number>();
  for (const item of rankedItems) {
    if (!categoryRank.has(item.category)) {
      categoryRank.set(item.category, categoryRank.size);
    }
  }

  return [...categoryNames].sort((a, b) => {
    const leftRank = categoryRank.get(a) ?? Number.MAX_SAFE_INTEGER;
    const rightRank = categoryRank.get(b) ?? Number.MAX_SAFE_INTEGER;
    return leftRank - rightRank || getCategoryOrder(a) - getCategoryOrder(b);
  });
}

export function groupByCategory<T extends { category: string }>(items: T[]): Record<string, T[]> {
  const groups: Record<string, T[]> = {};
  for (const item of items) {
    const list = groups[item.category] ?? [];
    list.push(item);
    groups[item.category] = list;
  }
  return groups;
}
