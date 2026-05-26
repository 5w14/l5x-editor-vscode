import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Copy, Plus, Search, X } from "lucide-react";
import { vscodeApi } from "../vscodeApi";
import { Button } from "./ui/button";
import type {
  InstructionSegment,
  InstructionSource,
  BranchSegment,
  RailSegment,
} from "../instruction-renderers/types";
import {
  getInstructionRenderer,
  getOperandLabel,
  getOperandMetadata,
  getOutputOperandMetadata,
  registerOperandMetadata,
  unregisterOperandLabels,
} from "../instruction-renderers/registry";
import {
  aoiOperandMetadata,
  aoiOutputOperandMetadata,
  createInstructionSegment,
  type InstructionCatalogItem,
} from "../instruction-catalog";
import {
  hasInstructionIcon,
  outputInstructionMnemonics,
} from "../instruction-renderers/instruction-icons";
import {
  createInstructionRoleResolver,
  getRungValidationErrors,
  type InstructionRoleResolver,
  parseRailSegments as parseRailModelSegments,
  rightAlignedSegmentStartIndex,
  segmentPlacementRole,
} from "../ladder-rail-model";
import { InstructionPicker } from "./instruction-picker";
import type { AoiNode } from "../types";

const INLINE_INSTRUCTION_WIDTH = 108;
const BOX_MIN_WIDTH = 118;
const BOX_MAX_WIDTH = 230;
const BOX_EDIT_MIN_WIDTH = 230;
const BOX_TITLE_HEIGHT = 18;
const BOX_ROW_HEIGHT = 18;
const BOX_OUTPUT_GAP = 7;
const BOX_OUTPUT_MIN_WIDTH = 36;
const BOX_OUTPUT_MAX_WIDTH = 180;
const BOX_OUTPUT_TOP = 34;
const BOX_OUTPUT_ROW_HEIGHT = 17;
const WIRE_WIDTH = 24;
const BRANCH_PADDING = 16;
const BRANCH_LANE_HEIGHT = 64;
const INLINE_INSTRUCTION_HEIGHT = 64;
const RAIL_Y = 30;
const INLINE_ICON_WIDTH = 34;
const RAIL_HIT_Y_TOLERANCE = 72;
const RAIL_HIT_X_MARGIN = 36;
const INSTRUCTION_HIT_MARGIN = 18;
const BRANCH_LANE_LEFT_HIT_WIDTH = 44;
const BRANCH_LANE_LEFT_HIT_MARGIN = 24;
const BRANCH_LANE_BODY_HIT_MARGIN = 36;
const INSERT_SLOT_WIDTH = 24;
const DROP_PREVIEW_GAP = 12;
const INSTRUCTION_DRAG_MIME = "application/x-plc-instruction";
const RUNG_DRAG_MIME = "application/x-plc-rung-index";
const DELETE_KEY_SEQUENCE_MS = 700;
const KEYBOARD_INSERT_PREVIEW_WIDTH = 138;
const QUICK_MOTION = { duration: 0.12, ease: "easeOut" } as const;
const REMOVE_ANIMATION_MS = 120;
const MOVE_SETTLE_ANIMATION_MS = 220;
const EMPTY_INSTRUCTION_SOURCES: InstructionSource[] = [];

interface WireSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const outputMnemonics = new Set(outputInstructionMnemonics);

interface Rung {
  id: string;
  number: string;
  text: string;
}

type RailPath = number[];

interface InstructionLocation {
  rungIndex: number;
  railPath: RailPath;
  index: number;
}

interface InstructionHoverTarget extends InstructionLocation {
  element: HTMLElement | null;
  instruction: InstructionSegment;
}

interface InstructionElementTarget extends InstructionLocation {
  element: HTMLElement | null;
}

interface InstructionDragPayload {
  kind: "instruction";
  dragId: string;
  source: InstructionLocation;
  instruction: InstructionSegment;
  width: number;
  height: number;
}

interface InsertPickerState {
  error?: string;
  target: InstructionLocation;
  x: number;
  y: number;
}

type DeleteConfirmTargetKind = "instruction" | "branch" | "branchLane" | "rung";

interface DeleteConfirmState extends InstructionLocation {
  expiresAt: number;
  laneIndex?: number;
  targetKind: DeleteConfirmTargetKind;
}

interface PointerPoint {
  x: number;
  y: number;
}

interface BranchLaneTarget {
  branch: InstructionLocation;
  element: HTMLElement | null;
  laneIndex: number;
  position: "above" | "below";
}

interface InsertTargetCandidate {
  anchorX: number;
  area: number;
  boundsDistance: number;
  depth: number;
  element: HTMLElement;
  horizontalDistance: number;
  inHotBand: boolean;
  insideRail: boolean;
  slotDistance: number;
  target: InstructionLocation;
  verticalDistance: number;
  railY: number;
}

interface RailStepGeometry {
  left: number;
  right: number;
  width: number;
}

interface InsertSlotGeometry {
  element: HTMLElement;
  index: number;
  railPath: RailPath;
}

interface RailGeometry {
  area: number;
  bounds: { bottom: number; left: number; right: number; top: number };
  element: HTMLElement;
  railPath: RailPath;
  rungIndex: number;
  segmentCount: number;
  slots: InsertSlotGeometry[];
  steps: RailStepGeometry[];
}

interface DragGeometryCache {
  rails: RailGeometry[];
  rungElement: HTMLElement;
  rungIndex: number;
}

interface RailSizingContext {
  activeDropTarget?: InstructionLocation;
  draggingInstruction?: InstructionDragPayload;
  keyboardInsertTarget?: InstructionLocation;
  rungIndex: number;
}

type SelectedTarget =
  | { kind: "instruction"; location: InstructionLocation; text: string }
  | { kind: "rung"; rungIndex: number; text: string };

export function RungList({
  aois,
  breakpoints = {},
  currentInstructionId,
  instructionSources = {},
  routineId,
  rungs,
  tagValues,
}: {
  aois?: AoiNode[];
  breakpoints?: Record<string, boolean>;
  currentInstructionId?: string;
  instructionSources?: Record<string, InstructionSource[]>;
  routineId: string;
  rungs: Rung[];
  tagValues?: Record<string, string | undefined>;
}): React.ReactElement {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const activeDropTargetRef = React.useRef<InstructionLocation | undefined>(undefined);
  const dragGeometryRef = React.useRef<DragGeometryCache | undefined>(undefined);
  const dropIndicatorRef = React.useRef<HTMLDivElement>(null);
  const [drafts, setDrafts] = React.useState(() => rungs.map((rung) => rung.text));
  const [localBreakpoints, setLocalBreakpoints] = React.useState(breakpoints);
  const serverDraftsRef = React.useRef(rungs.map((rung) => rung.text));
  const pendingDraftsRef = React.useRef<string[][]>([]);
  const pendingBreakpointsRef = React.useRef<Record<string, boolean>>({});
  const [dragIndex, setDragIndex] = React.useState<number | undefined>();
  const [hoveredInstruction, setHoveredInstruction] = React.useState<InstructionHoverTarget>();
  const [draggingInstruction, setDraggingInstruction] = React.useState<InstructionDragPayload>();
  const [activeDropTarget, setActiveDropTarget] = React.useState<InstructionLocation>();
  const [keyboardInsertTarget, setKeyboardInsertTarget] = React.useState<InstructionLocation>();
  const [insertPicker, setInsertPicker] = React.useState<InsertPickerState>();
  const [deleteConfirm, setDeleteConfirm] = React.useState<DeleteConfirmState>();
  const [removingInstruction, setRemovingInstruction] = React.useState<InstructionLocation>();
  const [settledInstruction, setSettledInstruction] = React.useState<InstructionLocation>();
  const [selectedTarget, setSelectedTarget] = React.useState<SelectedTarget>();
  const [findQuery, setFindQuery] = React.useState("");
  const [findCursor, setFindCursor] = React.useState(0);
  const lastPointerRef = React.useRef<PointerPoint | undefined>(undefined);
  const resolveInstructionRole = React.useMemo(() => createInstructionRoleResolver(aois), [aois]);
  React.useEffect(() => {
    for (const aoi of aois ?? []) {
      registerOperandMetadata(aoi.name, aoiOperandMetadata(aoi), aoiOutputOperandMetadata(aoi));
    }
    return () => {
      for (const aoi of aois ?? []) unregisterOperandLabels(aoi.name);
    };
  }, [aois]);
  const currentSourceInstructionId = React.useMemo(() => {
    if (!currentInstructionId) return undefined;
    return Object.values(instructionSources)
      .flat()
      .find((source) => source.id === currentInstructionId)?.id;
  }, [currentInstructionId, instructionSources]);

  React.useEffect(() => {
    // Breakpoint toggles refresh the document too; keep newer optimistic rung edits
    // until their matching server snapshot arrives.
    const incomingDrafts = rungs.map((rung) => rung.text);
    setDrafts((currentDrafts) => {
      const acknowledgedIndex = pendingDraftsRef.current.findIndex((pendingDrafts) =>
        sameDraftTexts(pendingDrafts, incomingDrafts),
      );
      if (acknowledgedIndex >= 0) {
        pendingDraftsRef.current = pendingDraftsRef.current.slice(acknowledgedIndex + 1);
        serverDraftsRef.current = incomingDrafts;
        if (pendingDraftsRef.current.length > 0) return currentDrafts;
        return sameDraftTexts(currentDrafts, incomingDrafts) ? currentDrafts : incomingDrafts;
      }

      if (
        pendingDraftsRef.current.length > 0 &&
        sameDraftTexts(incomingDrafts, serverDraftsRef.current)
      ) {
        return currentDrafts;
      }

      pendingDraftsRef.current = [];
      serverDraftsRef.current = incomingDrafts;
      return sameDraftTexts(currentDrafts, incomingDrafts) ? currentDrafts : incomingDrafts;
    });
  }, [rungs]);
  React.useEffect(() => {
    setLocalBreakpoints((current) => {
      const nextPending = Object.fromEntries(
        Object.entries(pendingBreakpointsRef.current).filter(
          ([instructionId, enabled]) => breakpoints[instructionId] !== enabled,
        ),
      );
      pendingBreakpointsRef.current = nextPending;
      const next = { ...breakpoints, ...nextPending };
      return sameBreakpointMap(current, next) ? current : next;
    });
  }, [breakpoints]);
  React.useEffect(() => {
    activeDropTargetRef.current = activeDropTarget;
  }, [activeDropTarget]);
  React.useLayoutEffect(() => {
    if (draggingInstruction) dragGeometryRef.current = undefined;
  }, [draggingInstruction]);
  React.useEffect(() => {
    dragGeometryRef.current = undefined;
    if (!draggingInstruction) {
      hideDropIndicator();
      setResolvedDropTarget(undefined);
    }
  }, [draggingInstruction]);
  React.useEffect(() => {
    if (!draggingInstruction) return;

    function clearInstructionDrag(): void {
      dragGeometryRef.current = undefined;
      hideDropIndicator();
      setResolvedDropTarget(undefined);
      setDraggingInstruction(undefined);
    }

    window.addEventListener("dragend", clearInstructionDrag, { capture: true });
    return () => window.removeEventListener("dragend", clearInstructionDrag, { capture: true });
  }, [draggingInstruction]);
  React.useEffect(() => {
    if (!deleteConfirm) return;
    const timeout = window.setTimeout(
      () => {
        setDeleteConfirm((current) =>
          current && sameLocation(current, deleteConfirm) ? undefined : current,
        );
      },
      Math.max(0, deleteConfirm.expiresAt - performance.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [deleteConfirm]);
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || isEditableEventTarget(event.target)) return;

      const key = event.key.toLowerCase();
      const command = event.ctrlKey || event.metaKey;
      if (command && key === "f") {
        event.preventDefault();
        event.stopPropagation();
        rootRef.current?.querySelector<HTMLInputElement>(".ladder-find-input")?.focus();
        return;
      }
      if (command && key === "c" && selectedTarget) {
        event.preventDefault();
        event.stopPropagation();
        void copyText(selectedTarget.text);
        return;
      }
      if (command && key === "z") {
        event.preventDefault();
        event.stopPropagation();
        vscodeApi.postMessage({ type: event.shiftKey ? "redo" : "undo" });
        return;
      }
      if (command && key === "y") {
        event.preventDefault();
        event.stopPropagation();
        vscodeApi.postMessage({ type: "redo" });
        return;
      }
      if (key === "g") {
        const target = selectedInstructionTarget(selectedTarget);
        if (target) {
          event.preventDefault();
          event.stopPropagation();
          vscodeApi.postMessage({
            type: "goToInstructionTarget",
            mnemonic: target.mnemonic,
            operands: target.operands,
          });
          return;
        }
      }
      if (insertPicker) {
        if (key === "escape") {
          event.preventDefault();
          event.stopPropagation();
          closeInstructionPicker();
        }
        return;
      }

      if (key === "escape" && deleteConfirm) {
        event.preventDefault();
        event.stopPropagation();
        setDeleteConfirm(undefined);
        return;
      }

      if (key === "a") {
        event.preventDefault();
        event.stopPropagation();
        const nearest = closestInsertTarget(lastPointerRef.current);
        if (nearest) {
          openInstructionPicker(nearest.target, nearest.element, { temporary: true });
        }
        return;
      }

      if (key === "b") {
        event.preventDefault();
        event.stopPropagation();
        const leftRailLaneTarget = closestBranchLaneTarget(lastPointerRef.current, {
          leftRailOnly: true,
        });
        if (leftRailLaneTarget) {
          addBranchLane(
            leftRailLaneTarget.branch,
            leftRailLaneTarget.laneIndex,
            leftRailLaneTarget.position,
          );
          setDeleteConfirm(undefined);
          return;
        }

        const nearest = closestInsertTarget(lastPointerRef.current);
        if (nearest) {
          insertBranch(nearest.target);
          setDeleteConfirm(undefined);
          return;
        }

        const branchLaneTarget = closestBranchLaneTarget(lastPointerRef.current);
        if (branchLaneTarget) {
          addBranchLane(
            branchLaneTarget.branch,
            branchLaneTarget.laneIndex,
            branchLaneTarget.position,
          );
        }
        setDeleteConfirm(undefined);
        return;
      }

      if (key === "x") {
        const emptyRungTarget = getEmptyRungDeleteTarget(lastPointerRef.current);
        if (emptyRungTarget) {
          event.preventDefault();
          event.stopPropagation();
          const now = performance.now();
          if (
            deleteConfirm &&
            sameDeleteTarget(deleteConfirm, emptyRungTarget) &&
            now <= deleteConfirm.expiresAt
          ) {
            setDeleteConfirm(undefined);
            removeEmptyRung(emptyRungTarget.rungIndex);
          } else {
            setDeleteConfirm({
              ...emptyRungTarget,
              expiresAt: now + DELETE_KEY_SEQUENCE_MS,
            });
          }
          return;
        }
      }

      const pointerInstruction =
        closestInstructionTarget(lastPointerRef.current) ?? hoveredInstruction;
      if (key === "x" && pointerInstruction) {
        event.preventDefault();
        event.stopPropagation();
        const now = performance.now();
        if (
          deleteConfirm?.targetKind === "instruction" &&
          sameLocation(deleteConfirm, pointerInstruction) &&
          now <= deleteConfirm.expiresAt
        ) {
          setDeleteConfirm(undefined);
          removeInstruction(pointerInstruction);
        } else {
          setDeleteConfirm({
            ...cloneLocation(pointerInstruction),
            expiresAt: now + DELETE_KEY_SEQUENCE_MS,
            targetKind: "instruction",
          });
        }
        return;
      }

      if (key === "x") {
        const branchLaneTarget = closestBranchLaneTarget(lastPointerRef.current);
        const deleteTarget = branchLaneTarget
          ? getEmptyBranchDeleteTarget(branchLaneTarget)
          : undefined;
        if (!deleteTarget) return;

        event.preventDefault();
        event.stopPropagation();
        const now = performance.now();
        if (
          deleteConfirm &&
          sameDeleteTarget(deleteConfirm, deleteTarget) &&
          now <= deleteConfirm.expiresAt
        ) {
          setDeleteConfirm(undefined);
          if (deleteTarget.targetKind === "branch") removeEmptyBranch(deleteTarget);
          else {
            removeEmptyBranchLane(
              deleteTarget,
              deleteTarget.laneIndex ?? branchLaneTarget!.laneIndex,
            );
          }
        } else {
          setDeleteConfirm({
            ...deleteTarget,
            expiresAt: now + DELETE_KEY_SEQUENCE_MS,
          });
        }
      }
    }

    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [deleteConfirm, hoveredInstruction, insertPicker, drafts, rungs, routineId, selectedTarget]);

  const findMatches = React.useMemo(() => {
    const needle = findQuery.trim().toLowerCase();
    if (!needle) return [];
    return rungs
      .map((rung, index) => ({ rung, index, text: `${rung.number} ${drafts[index] ?? rung.text}` }))
      .filter(({ text }) => text.toLowerCase().includes(needle));
  }, [drafts, findQuery, rungs]);

  React.useEffect(() => {
    setFindCursor(0);
  }, [findQuery]);

  React.useEffect(() => {
    const match = findMatches[findCursor % Math.max(findMatches.length, 1)];
    if (!match) return;
    const element = rootRef.current?.querySelector<HTMLElement>(
      `[data-rung-index="${match.index}"].ladder-rung-editor`,
    );
    element?.scrollIntoView({ block: "center", inline: "nearest" });
    setSelectedTarget({
      kind: "rung",
      rungIndex: match.index,
      text: drafts[match.index] ?? match.rung.text,
    });
  }, [drafts, findCursor, findMatches]);

  if (rungs.length === 0) {
    return (
      <div className="m-2 flex items-center justify-between gap-3 border border-border p-3 text-muted-foreground">
        <span>No RLL rungs found.</span>
        <Button
          aria-label="Add first rung"
          className="h-8 gap-1"
          onClick={() => commitRoutine(["NOP();"])}
          type="button"
          variant="secondary"
        >
          <Plus aria-hidden="true" size={14} strokeWidth={2} />
          <span>Rung</span>
        </Button>
      </div>
    );
  }

  function commitRoutine(nextDrafts: string[]): void {
    queuePendingDrafts(nextDrafts);
    setDrafts(nextDrafts);
    vscodeApi.postMessage({ type: "replaceRungs", rungTexts: nextDrafts });
  }

  function commitDraftChanges(nextDrafts: string[], changedIndexes: number[]): void {
    const uniqueIndexes = [...new Set(changedIndexes)].filter(
      (index) =>
        index >= 0 &&
        index < rungs.length &&
        (drafts[index] ?? rungs[index]?.text ?? "") !== (nextDrafts[index] ?? ""),
    );
    if (uniqueIndexes.length === 0) return;

    if (uniqueIndexes.length === 1) {
      const index = uniqueIndexes[0]!;
      const rung = rungs[index];
      if (!rung) return;
      queuePendingDrafts(nextDrafts);
      setDrafts(nextDrafts);
      vscodeApi.postMessage({ type: "updateRung", rungId: rung.id, text: nextDrafts[index] });
      return;
    }

    queuePendingDrafts(nextDrafts);
    setDrafts(nextDrafts);
    vscodeApi.postMessage({
      type: "updateRungs",
      updates: uniqueIndexes
        .map((index) => {
          const rung = rungs[index];
          return rung ? { rungId: rung.id, text: nextDrafts[index] ?? "" } : undefined;
        })
        .filter(Boolean),
    });
  }

  function queuePendingDrafts(nextDrafts: string[]): void {
    pendingDraftsRef.current = [...pendingDraftsRef.current, [...nextDrafts]];
  }

  function toggleLocalBreakpoint(instructionId: string): void {
    setLocalBreakpoints((current) => {
      const enabled = !(current[instructionId] ?? false);
      pendingBreakpointsRef.current = {
        ...pendingBreakpointsRef.current,
        [instructionId]: enabled,
      };
      return { ...current, [instructionId]: enabled };
    });
  }

  function insertRung(index: number): void {
    const next = [...drafts];
    next.splice(index, 0, "NOP();");
    commitRoutine(next);
  }

  function moveRung(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= drafts.length || to >= drafts.length) return;
    const next = [...drafts];
    const [moved] = next.splice(from, 1);
    if (moved === undefined) return;
    next.splice(to, 0, moved);
    commitRoutine(next);
  }

  function updateRungText(index: number, text: string): void {
    const next = drafts.map((draft, draftIndex) => (draftIndex === index ? text : draft));
    commitDraftChanges(next, [index]);
  }

  function insertInstruction(target: InstructionLocation, item: InstructionCatalogItem): void {
    const root = parseDraftSegments(target.rungIndex);
    if (!root) {
      showInsertError(target, "Could not resolve this rung location.");
      return;
    }
    const instruction = createInstructionSegment(item);

    const nextRoot = updateRailAtPath(root, target.railPath, (rail) =>
      insertAtRail(rail, target.index, instruction),
    );
    if (!nextRoot) {
      showInsertError(target, "Could not resolve this branch location.");
      return;
    }

    const next = [...drafts];
    next[target.rungIndex] = serializeRootSegments(nextRoot);
    commitDraftChanges(next, [target.rungIndex]);
    setInsertPicker(undefined);
    setKeyboardInsertTarget(undefined);
  }

  function insertBranch(target: InstructionLocation): void {
    const root = parseDraftSegments(target.rungIndex);
    if (!root) return;

    const nextRoot = updateRailAtPath(root, target.railPath, (rail) =>
      insertAtRail(rail, target.index, createEmptyBranch()),
    );
    if (!nextRoot) return;

    const next = [...drafts];
    next[target.rungIndex] = serializeRootSegments(nextRoot);
    commitDraftChanges(next, [target.rungIndex]);
    setKeyboardInsertTarget(undefined);
  }

  function updateBranchAt(
    target: InstructionLocation,
    update: (branch: BranchSegment) => BranchSegment | undefined,
  ): void {
    const root = parseDraftSegments(target.rungIndex);
    if (!root) return;

    let changed = false;
    const nextRoot = updateRailAtPath(root, target.railPath, (rail) => {
      const branch = rail[target.index];
      if (!branch || branch.kind !== "branch") return rail;

      const updatedBranch = update(branch);
      changed = true;
      if (!updatedBranch) return rail.filter((_, index) => index !== target.index);

      const nextRail = [...rail];
      nextRail[target.index] = updatedBranch;
      return nextRail;
    });
    if (!changed || !nextRoot) return;

    const next = [...drafts];
    next[target.rungIndex] = serializeRootSegments(nextRoot);
    commitDraftChanges(next, [target.rungIndex]);
  }

  function addBranchLane(
    target: InstructionLocation,
    laneIndex: number,
    position: "above" | "below",
  ): void {
    updateBranchAt(target, (branch) => {
      const nextLanes = branch.lanes.map((lane) => [...lane]);
      const insertIndex = clamp(
        position === "above" ? laneIndex : laneIndex + 1,
        0,
        nextLanes.length,
      );
      nextLanes.splice(insertIndex, 0, []);
      return { kind: "branch", lanes: nextLanes };
    });
  }

  function getEmptyBranchDeleteTarget(
    target: BranchLaneTarget,
  ): Omit<DeleteConfirmState, "expiresAt"> | undefined {
    const root = parseDraftSegments(target.branch.rungIndex);
    if (!root) return;
    const branch = getBranchAtPath(root, target.branch);
    if (!branch) return;
    const lane = branch.lanes[target.laneIndex];
    if (!lane || lane.some(segmentHasContent)) return undefined;

    if (!branchHasContent(branch)) {
      return {
        ...cloneLocation(target.branch),
        targetKind: "branch",
      };
    }

    return {
      ...cloneLocation(target.branch),
      laneIndex: target.laneIndex,
      targetKind: "branchLane",
    };
  }

  function getEmptyRungDeleteTarget(
    point: PointerPoint | undefined,
  ): Omit<DeleteConfirmState, "expiresAt"> | undefined {
    const rungIndex =
      selectedTarget?.kind === "rung" ? selectedTarget.rungIndex : closestRungIndex(point);
    if (rungIndex === undefined || !isEmptyRung(rungIndex)) return undefined;
    return { rungIndex, railPath: [], index: 0, targetKind: "rung" };
  }

  function isEmptyRung(index: number): boolean {
    const root = parseDraftSegments(index);
    return Boolean(root && root.length === 0);
  }

  function removeEmptyRung(index: number): void {
    if (!isEmptyRung(index)) return;
    const next = drafts.filter((_, draftIndex) => draftIndex !== index);
    commitRoutine(next);
    setSelectedTarget(undefined);
    setHoveredInstruction(undefined);
  }

  function removeEmptyBranch(target: InstructionLocation): void {
    const root = parseDraftSegments(target.rungIndex);
    if (!root) return;

    let removed = false;
    const nextRoot = updateRailAtPath(root, target.railPath, (rail) => {
      const branch = rail[target.index];
      if (!branch || branch.kind !== "branch" || branchHasContent(branch)) return rail;
      removed = true;
      return rail.filter((_, index) => index !== target.index);
    });
    if (!removed || !nextRoot) return;

    const next = [...drafts];
    next[target.rungIndex] = serializeRootSegments(nextRoot);
    commitDraftChanges(next, [target.rungIndex]);
  }

  function removeEmptyBranchLane(target: InstructionLocation, laneIndex: number): void {
    const root = parseDraftSegments(target.rungIndex);
    if (!root) return;

    let changed = false;
    const nextRoot = updateRailAtPath(root, target.railPath, (rail) => {
      const branch = rail[target.index];
      if (!branch || branch.kind !== "branch") return rail;

      const lane = branch.lanes[laneIndex];
      if (!lane || lane.some(segmentHasContent)) return rail;

      const remainingLanes = branch.lanes.filter((_, index) => index !== laneIndex);
      changed = true;
      if (remainingLanes.length === 0) return rail.filter((_, index) => index !== target.index);
      if (remainingLanes.length === 1) {
        const [remainingLane] = remainingLanes;
        if (!remainingLane || remainingLane.length === 0) {
          return rail.filter((_, index) => index !== target.index);
        }
        return [...rail.slice(0, target.index), ...remainingLane, ...rail.slice(target.index + 1)];
      }

      const nextRail = [...rail];
      nextRail[target.index] = { kind: "branch", lanes: remainingLanes };
      return nextRail;
    });
    if (!changed || !nextRoot) return;

    const next = [...drafts];
    next[target.rungIndex] = serializeRootSegments(nextRoot);
    commitDraftChanges(next, [target.rungIndex]);
  }

  function removeInstruction(target: InstructionLocation): void {
    const root = parseDraftSegments(target.rungIndex);
    if (!root) return;

    let removed = false;
    const nextRoot = updateRailAtPath(root, target.railPath, (rail) => {
      if (rail[target.index]?.kind !== "instruction") return rail;
      removed = true;
      return rail.filter((_, index) => index !== target.index);
    });
    if (!removed || !nextRoot) return;

    const next = [...drafts];
    next[target.rungIndex] = serializeRootSegments(nextRoot);
    setRemovingInstruction(cloneLocation(target));
    window.setTimeout(() => {
      commitDraftChanges(next, [target.rungIndex]);
      setHoveredInstruction(undefined);
      setRemovingInstruction((current) =>
        current && sameLocation(current, target) ? undefined : current,
      );
    }, REMOVE_ANIMATION_MS);
  }

  function markInstructionSettled(target: InstructionLocation): void {
    const settled = cloneLocation(target);
    setSettledInstruction(settled);
    window.setTimeout(() => {
      setSettledInstruction((current) =>
        current && sameLocation(current, settled) ? undefined : current,
      );
    }, MOVE_SETTLE_ANIMATION_MS);
  }

  function moveInstruction(payload: InstructionDragPayload, target: InstructionLocation): void {
    const source = payload.source;
    if (
      source.rungIndex === target.rungIndex &&
      sameRailPath(source.railPath, target.railPath) &&
      (target.index === source.index || target.index === source.index + 1)
    ) {
      setResolvedDropTarget(undefined);
      return;
    }

    const next = [...drafts];
    if (source.rungIndex === target.rungIndex) {
      const root = parseDraftSegments(source.rungIndex);
      if (!root) return;

      let moved: InstructionSegment | undefined;
      const removedRoot = updateRailAtPath(root, source.railPath, (rail) => {
        const segment = rail[source.index];
        if (!segment || segment.kind !== "instruction") return rail;
        moved = stripDebugFields(segment);
        return rail.filter((_, index) => index !== source.index);
      });
      if (!removedRoot || !moved) return;

      const adjustedTarget = adjustTargetAfterRemoval(target, source);
      const insertedRoot = updateRailAtPath(removedRoot, adjustedTarget.railPath, (rail) =>
        insertAtRail(rail, adjustedTarget.index, moved!),
      );
      if (!insertedRoot) return;

      next[source.rungIndex] = serializeRootSegments(insertedRoot);
      commitDraftChanges(next, [source.rungIndex]);
      markInstructionSettled(adjustedTarget);
      setResolvedDropTarget(undefined);
      return;
    }

    const sourceRoot = parseDraftSegments(source.rungIndex);
    const targetRoot = parseDraftSegments(target.rungIndex);
    if (!sourceRoot || !targetRoot) return;

    let moved: InstructionSegment | undefined;
    const removedSourceRoot = updateRailAtPath(sourceRoot, source.railPath, (rail) => {
      const segment = rail[source.index];
      if (!segment || segment.kind !== "instruction") return rail;
      moved = stripDebugFields(segment);
      return rail.filter((_, index) => index !== source.index);
    });
    if (!removedSourceRoot || !moved) return;

    const insertedTargetRoot = updateRailAtPath(targetRoot, target.railPath, (rail) =>
      insertAtRail(rail, target.index, moved!),
    );
    if (!insertedTargetRoot) {
      return;
    }

    next[source.rungIndex] = serializeRootSegments(removedSourceRoot);
    next[target.rungIndex] = serializeRootSegments(insertedTargetRoot);
    commitDraftChanges(next, [source.rungIndex, target.rungIndex]);
    markInstructionSettled(target);
    setResolvedDropTarget(undefined);
  }

  function openInstructionPicker(
    target: InstructionLocation,
    element: HTMLElement | null,
    options: { temporary?: boolean } = {},
  ): void {
    const rect = element?.getBoundingClientRect();
    if (options.temporary) {
      setKeyboardInsertTarget(cloneLocation(target));
    }
    setInsertPicker({
      target: cloneLocation(target),
      x: rect ? rect.left + rect.width / 2 : window.innerWidth / 2,
      y: rect ? rect.top + rect.height / 2 : window.innerHeight / 2,
    });
  }

  function showInsertError(target: InstructionLocation, error: string): void {
    setInsertPicker((current) =>
      current && sameLocation(current.target, target) ? { ...current, error } : current,
    );
  }

  function closeInstructionPicker(): void {
    setInsertPicker(undefined);
    setKeyboardInsertTarget(undefined);
  }

  function setResolvedDropTarget(target: InstructionLocation | undefined): void {
    const nextTarget = target ? cloneLocation(target) : undefined;
    const currentTarget = activeDropTargetRef.current;
    if (
      (!currentTarget && !nextTarget) ||
      (currentTarget && nextTarget && sameLocation(currentTarget, nextTarget))
    ) {
      return;
    }

    activeDropTargetRef.current = nextTarget;
    setActiveDropTarget(nextTarget);
  }

  function closestInsertTarget(
    point?: PointerPoint,
  ): { target: InstructionLocation; element: HTMLElement } | undefined {
    return resolveInsertTarget(point, { useDragCache: false });
  }

  function resolveInsertTarget(
    point: PointerPoint | undefined,
    options: { useDragCache: boolean },
  ): { target: InstructionLocation; element: HTMLElement } | undefined {
    const best = resolveInsertCandidate(point, options);
    return best ? { target: best.target, element: best.element } : undefined;
  }

  function resolveInsertCandidate(
    point: PointerPoint | undefined,
    options: { useDragCache: boolean },
  ): InsertTargetCandidate | undefined {
    if (!point) return undefined;
    const root = rootRef.current;
    if (!root) return undefined;

    const rails = options.useDragCache
      ? getDragRailGeometry(root, point)
      : buildRailGeometryForPoint(root, point);
    const candidates = rails
      .map((rail) => insertCandidateForRailGeometry(rail, point))
      .filter((candidate): candidate is InsertTargetCandidate => Boolean(candidate));
    const best = candidates.sort(compareInsertTargetCandidates)[0];

    if (best?.inHotBand) {
      return best;
    }

    return undefined;
  }

  function showDropIndicator(candidate: InsertTargetCandidate): void {
    const indicator = dropIndicatorRef.current;
    if (!indicator) return;
    indicator.dataset.visible = "true";
    indicator.style.transform = `translate3d(${Math.round(candidate.anchorX)}px, ${Math.round(
      candidate.railY,
    )}px, 0)`;
  }

  function hideDropIndicator(): void {
    const indicator = dropIndicatorRef.current;
    if (!indicator) return;
    indicator.dataset.visible = "false";
  }

  function getDragRailGeometry(root: HTMLElement, point: PointerPoint): RailGeometry[] {
    const rungElement = rungElementAtPoint(root, point);
    if (!rungElement) {
      dragGeometryRef.current = undefined;
      return [];
    }

    const rungIndex = Number(rungElement.dataset.rungIndex);
    if (!Number.isFinite(rungIndex)) return [];

    const current = dragGeometryRef.current;
    if (current?.rungElement === rungElement && current.rungIndex === rungIndex) {
      return current.rails;
    }

    const rails = buildRailGeometry(rungElement);
    dragGeometryRef.current = { rails, rungElement, rungIndex };
    return rails;
  }

  function closestInstructionTarget(point?: PointerPoint): InstructionElementTarget | undefined {
    if (!point) return undefined;
    const root = rootRef.current;
    if (!root) return undefined;

    const candidates: Array<{
      area: number;
      depth: number;
      distance: number;
      target: InstructionElementTarget;
    }> = [];

    for (const element of Array.from(
      root.querySelectorAll<HTMLElement>(".ladder-instruction[data-instruction-index]"),
    )) {
      const target = locationFromInstructionElement(element);
      if (!target) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const bounds = expandBounds(domRectToBounds(rect), INSTRUCTION_HIT_MARGIN);
      const distance = distanceToBounds(point, bounds);
      if (distance > INSTRUCTION_HIT_MARGIN) continue;
      candidates.push({
        area: rect.width * rect.height,
        depth: target.railPath.length,
        distance,
        target: { ...target, element },
      });
    }

    return candidates.sort((left, right) => {
      if (left.distance !== right.distance) return left.distance - right.distance;
      if (left.depth !== right.depth) return right.depth - left.depth;
      return left.area - right.area;
    })[0]?.target;
  }

  function closestBranchLaneTarget(
    point: PointerPoint | undefined,
    options: { leftRailOnly?: boolean } = {},
  ): BranchLaneTarget | undefined {
    if (!point) return undefined;
    const root = rootRef.current;
    if (!root) return undefined;

    const candidates = Array.from(
      root.querySelectorAll<HTMLElement>(".ladder-branch-lane[data-branch-lane-index]"),
    );
    let best:
      | {
          area: number;
          distance: number;
          target: BranchLaneTarget;
        }
      | undefined;

    for (const element of candidates) {
      const branchElement = element.closest<HTMLElement>(".ladder-branch[data-branch-index]");
      if (!branchElement) continue;
      const branch = locationFromBranchElement(branchElement);
      if (!branch) continue;
      const laneIndex = Number(element.dataset.branchLaneIndex);
      if (!Number.isFinite(laneIndex)) continue;

      const laneRect = element.getBoundingClientRect();
      const branchRect = branchElement.getBoundingClientRect();
      const bounds = options.leftRailOnly
        ? {
            bottom: laneRect.bottom,
            left: branchRect.left - BRANCH_LANE_LEFT_HIT_MARGIN,
            right: branchRect.left + BRANCH_LANE_LEFT_HIT_WIDTH,
            top: laneRect.top,
          }
        : {
            bottom: laneRect.bottom,
            left: branchRect.left - BRANCH_LANE_BODY_HIT_MARGIN,
            right: branchRect.right + BRANCH_LANE_BODY_HIT_MARGIN,
            top: laneRect.top,
          };
      const distance = distanceToBounds(point, bounds);
      if (options.leftRailOnly && distance > BRANCH_LANE_LEFT_HIT_MARGIN) continue;
      if (!options.leftRailOnly && distance > BRANCH_LANE_BODY_HIT_MARGIN) continue;

      const position = point.y < laneRect.top + laneRect.height / 2 ? "above" : "below";
      const target = { branch, element, laneIndex, position } satisfies BranchLaneTarget;
      const area = laneRect.width * laneRect.height;
      const depth = branch.railPath.length;
      if (
        !best ||
        distance < best.distance ||
        (distance === best.distance && depth > best.target.branch.railPath.length) ||
        (distance === best.distance &&
          depth === best.target.branch.railPath.length &&
          area < best.area)
      ) {
        best = { area, distance, target };
      }
    }

    return best?.target;
  }

  function handleInstructionDragOver(event: React.DragEvent<HTMLElement>): void {
    if (!hasInstructionDrag(event.dataTransfer)) return;
    event.preventDefault();

    const candidate = resolveInsertCandidate(
      { x: event.clientX, y: event.clientY },
      { useDragCache: true },
    );
    const payload = draggingInstruction ?? readInstructionDrag(event.dataTransfer);
    if (!candidate || !payload || !canDropInstruction(payload, candidate.target)) {
      event.dataTransfer.dropEffect = "none";
      hideDropIndicator();
      setResolvedDropTarget(undefined);
      return;
    }

    event.dataTransfer.dropEffect = "move";
    setResolvedDropTarget(candidate.target);
    showDropIndicator(candidate);
  }

  function handleInstructionDrop(event: React.DragEvent<HTMLElement>): void {
    if (!hasInstructionDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();

    const nearest = resolveInsertTarget(
      { x: event.clientX, y: event.clientY },
      { useDragCache: true },
    );
    const payload = draggingInstruction ?? readInstructionDrag(event.dataTransfer);
    if (
      nearest &&
      payload &&
      !isNoopInstructionMove(payload, nearest.target) &&
      canDropInstruction(payload, nearest.target)
    ) {
      moveInstruction(payload, cloneLocation(nearest.target));
    }
    hideDropIndicator();
    dragGeometryRef.current = undefined;
    setResolvedDropTarget(undefined);
  }

  function parseDraftSegments(index: number): RailSegment[] | undefined {
    const rung = rungs[index];
    if (!rung) return undefined;
    return parseRailSegments(stripTerminator(drafts[index] ?? rung.text), "", routineId, rung.id);
  }

  function canDropInstruction(
    payload: InstructionDragPayload,
    target: InstructionLocation,
  ): boolean {
    const source = payload.source;
    if (
      source.rungIndex === target.rungIndex &&
      sameRailPath(source.railPath, target.railPath) &&
      (target.index === source.index || target.index === source.index + 1)
    ) {
      return true;
    }

    if (source.rungIndex === target.rungIndex) {
      const root = parseDraftSegments(source.rungIndex);
      if (!root) return false;
      let moved: InstructionSegment | undefined;
      const removedRoot = updateRailAtPath(root, source.railPath, (rail) => {
        const segment = rail[source.index];
        if (!segment || segment.kind !== "instruction") return rail;
        moved = stripDebugFields(segment);
        return rail.filter((_, index) => index !== source.index);
      });
      if (!removedRoot || !moved) return false;
      const adjustedTarget = adjustTargetAfterRemoval(target, source);
      const insertedRoot = updateRailAtPath(removedRoot, adjustedTarget.railPath, (rail) =>
        insertAtRail(rail, adjustedTarget.index, moved!),
      );
      return Boolean(insertedRoot);
    }

    const sourceRoot = parseDraftSegments(source.rungIndex);
    const targetRoot = parseDraftSegments(target.rungIndex);
    if (!sourceRoot || !targetRoot) return false;

    let moved: InstructionSegment | undefined;
    const removedSourceRoot = updateRailAtPath(sourceRoot, source.railPath, (rail) => {
      const segment = rail[source.index];
      if (!segment || segment.kind !== "instruction") return rail;
      moved = stripDebugFields(segment);
      return rail.filter((_, index) => index !== source.index);
    });
    if (!removedSourceRoot || !moved) return false;

    const insertedTargetRoot = updateRailAtPath(targetRoot, target.railPath, (rail) =>
      insertAtRail(rail, target.index, moved!),
    );
    return Boolean(insertedTargetRoot);
  }

  return (
    <div
      ref={rootRef}
      className="ladder-workspace min-w-max p-2"
      onPointerEnter={(event) => {
        lastPointerRef.current = { x: event.clientX, y: event.clientY };
        rootRef.current?.focus({ preventScroll: true });
      }}
      onPointerMove={(event) => {
        lastPointerRef.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerLeave={() => {
        lastPointerRef.current = undefined;
      }}
      onDragEnter={handleInstructionDragOver}
      onDragOver={handleInstructionDragOver}
      onDrop={handleInstructionDrop}
      onDragLeave={(event) => {
        if (!hasInstructionDrag(event.dataTransfer)) return;
        const relatedTarget = event.relatedTarget;
        if (relatedTarget instanceof Node && rootRef.current?.contains(relatedTarget)) return;
        hideDropIndicator();
        dragGeometryRef.current = undefined;
        setResolvedDropTarget(undefined);
      }}
      tabIndex={-1}
    >
      <div className="ladder-toolbar mb-2 flex items-center gap-2 border-b border-border pb-2">
        <Button
          aria-label="Add rung"
          onClick={() => insertRung(drafts.length)}
          size="sm"
          type="button"
          variant="secondary"
        >
          <Plus aria-hidden="true" size={14} strokeWidth={2} />
          <span>Rung</span>
        </Button>
        <div className="ml-2 flex items-center gap-1">
          <Search aria-hidden="true" className="text-muted-foreground" size={14} />
          <input
            aria-label="Find in ladder"
            className="ladder-find-input h-7 w-56 border border-border bg-input px-2 text-foreground outline-none focus:border-ring"
            onChange={(event) => setFindQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && findMatches.length > 0) {
                event.preventDefault();
                setFindCursor((current) =>
                  event.shiftKey
                    ? (current - 1 + findMatches.length) % findMatches.length
                    : (current + 1) % findMatches.length,
                );
              }
            }}
            placeholder="Find"
            value={findQuery}
          />
          {findQuery && (
            <span className="min-w-16 text-xs text-muted-foreground">
              {findMatches.length === 0
                ? "No results"
                : `${(findCursor % findMatches.length) + 1}/${findMatches.length}`}
            </span>
          )}
          <Button
            aria-label="Copy selection"
            disabled={!selectedTarget}
            onClick={() => selectedTarget && void copyText(selectedTarget.text)}
            size="sm"
            title="Copy selection"
            type="button"
            variant="ghost"
          >
            <Copy aria-hidden="true" size={14} />
          </Button>
        </div>
      </div>
      <div className="space-y-1">
        {rungs.map((rung, index) => {
          const rungActiveDropTarget =
            activeDropTarget?.rungIndex === index ? activeDropTarget : undefined;
          const rungKeyboardInsertTarget =
            keyboardInsertTarget?.rungIndex === index ? keyboardInsertTarget : undefined;
          const rungDraggingInstruction =
            draggingInstruction &&
            (rungActiveDropTarget || draggingInstruction.source.rungIndex === index)
              ? draggingInstruction
              : undefined;
          const rungDeleteConfirm = deleteConfirm?.rungIndex === index ? deleteConfirm : undefined;
          const rungRemovingInstruction =
            removingInstruction?.rungIndex === index ? removingInstruction : undefined;
          return (
            <div key={rung.id}>
              <Button
                aria-label={`Insert rung before rung ${rung.number}`}
                className="ladder-rung-insert-button"
                onClick={() => insertRung(index)}
                type="button"
                variant="secondary"
              >
                <Plus aria-hidden="true" size={12} strokeWidth={2} />
              </Button>
              <RungEditor
                activeDropTarget={rungActiveDropTarget}
                breakpointMap={localBreakpoints}
                currentInstructionId={
                  (instructionSources[rung.id] ?? EMPTY_INSTRUCTION_SOURCES).some(
                    (source) => source.id === currentSourceInstructionId,
                  )
                    ? currentSourceInstructionId
                    : undefined
                }
                draggingInstruction={rungDraggingInstruction}
                dragIndex={dragIndex}
                index={index}
                instructionSources={instructionSources[rung.id] ?? EMPTY_INSTRUCTION_SOURCES}
                deleteConfirm={rungDeleteConfirm}
                keyboardInsertTarget={rungKeyboardInsertTarget}
                moveRung={moveRung}
                openInstructionPicker={openInstructionPicker}
                removingInstruction={rungRemovingInstruction}
                routineId={routineId}
                rung={{ ...rung, text: drafts[index] ?? rung.text }}
                selectedTarget={selectedTarget}
                resolveInstructionRole={resolveInstructionRole}
                setSelectedTarget={setSelectedTarget}
                setDragIndex={setDragIndex}
                setDraggingInstruction={setDraggingInstruction}
                setHoveredInstruction={setHoveredInstruction}
                settledInstruction={
                  settledInstruction?.rungIndex === index ? settledInstruction : undefined
                }
                tagValues={tagValues}
                toggleLocalBreakpoint={toggleLocalBreakpoint}
                updateText={(text) => updateRungText(index, text)}
              />
            </div>
          );
        })}
        <Button
          aria-label="Append rung"
          className="ladder-rung-insert-button"
          onClick={() => insertRung(drafts.length)}
          type="button"
          variant="secondary"
        >
          <Plus aria-hidden="true" size={12} strokeWidth={2} />
        </Button>
      </div>
      <AnimatePresence>
        {insertPicker && (
          <InstructionPicker
            key={locationKey(insertPicker.target)}
            aois={aois}
            message={insertPicker.error}
            onClose={closeInstructionPicker}
            onSelect={(item) => insertInstruction(insertPicker.target, item)}
            state={{ x: insertPicker.x, y: insertPicker.y }}
          />
        )}
      </AnimatePresence>
      <div
        ref={dropIndicatorRef}
        aria-hidden="true"
        className="ladder-drop-indicator"
        data-visible="false"
      >
        <span className="ladder-drop-indicator-line" />
      </div>
    </div>
  );
}

type RungEditorProps = {
  activeDropTarget?: InstructionLocation;
  breakpointMap: Record<string, boolean>;
  currentInstructionId?: string;
  deleteConfirm?: DeleteConfirmState;
  draggingInstruction?: InstructionDragPayload;
  dragIndex: number | undefined;
  index: number;
  instructionSources: InstructionSource[];
  keyboardInsertTarget?: InstructionLocation;
  moveRung(from: number, to: number): void;
  openInstructionPicker(target: InstructionLocation, element: HTMLElement | null): void;
  removingInstruction?: InstructionLocation;
  routineId: string;
  rung: Rung;
  resolveInstructionRole: InstructionRoleResolver;
  selectedTarget?: SelectedTarget;
  setDragIndex(index: number | undefined): void;
  setDraggingInstruction(payload: InstructionDragPayload | undefined): void;
  setHoveredInstruction(target: InstructionHoverTarget | undefined): void;
  setSelectedTarget(target: SelectedTarget | undefined): void;
  settledInstruction?: InstructionLocation;
  tagValues?: Record<string, string | undefined>;
  toggleLocalBreakpoint(instructionId: string): void;
  updateText(text: string): void;
};

const RungEditor = React.memo(function RungEditor({
  activeDropTarget,
  breakpointMap,
  currentInstructionId,
  deleteConfirm,
  draggingInstruction,
  dragIndex,
  index,
  instructionSources,
  keyboardInsertTarget,
  moveRung,
  openInstructionPicker,
  removingInstruction,
  routineId,
  rung,
  resolveInstructionRole,
  selectedTarget,
  setDragIndex,
  setDraggingInstruction,
  setHoveredInstruction,
  setSelectedTarget,
  settledInstruction,
  tagValues,
  toggleLocalBreakpoint,
  updateText,
}: RungEditorProps): React.ReactElement {
  const instructions = React.useMemo(
    () => parseRailSegments(stripTerminator(rung.text), "", routineId, rung.id),
    [routineId, rung.id, rung.text],
  );
  const validationErrors = React.useMemo(
    () => getRungValidationErrors(instructions, resolveInstructionRole),
    [instructions, resolveInstructionRole],
  );
  const statusTitle = React.useMemo(() => {
    if (validationErrors.length === 0) return undefined;
    if (validationErrors.length === 1) return validationErrors[0]!.message;
    return `Rung has errors:\n${validationErrors.map((e) => `• ${e.message}`).join("\n")}`;
  }, [validationErrors]);
  const sizingContext = React.useMemo<RailSizingContext>(
    () => ({ activeDropTarget, draggingInstruction, keyboardInsertTarget, rungIndex: index }),
    [activeDropTarget, draggingInstruction, index, keyboardInsertTarget],
  );
  const metrics = React.useMemo(
    () => measureRail(instructions, sizingContext),
    [instructions, sizingContext],
  );
  const sourceCursor = { current: 0 };

  function commitInstructions(next: RailSegment[]): void {
    updateText(`${serializeSegments(next)};`);
  }

  return (
    <div
      className={[
        "ladder-rung-editor grid min-h-[92px] grid-cols-[44px_18px_12px_minmax(760px,1fr)_12px] bg-background hover:bg-accent",
        dragIndex === index ? "opacity-[0.62] outline outline-1 outline-ring" : "",
        selectedTarget?.kind === "rung" && selectedTarget.rungIndex === index
          ? "ladder-rung-selected"
          : "",
      ].join(" ")}
      data-rung-index={index}
      draggable
      onClick={(event) => {
        const target = event.target instanceof HTMLElement ? event.target : undefined;
        if (
          target?.closest(
            ".ladder-instruction, .ladder-insert-slot, .ladder-editor-button, button, input",
          )
        ) {
          return;
        }
        setSelectedTarget({ kind: "rung", rungIndex: index, text: rung.text });
      }}
      onDragEnd={() => setDragIndex(undefined)}
      onDragOver={(event) => {
        if (hasInstructionDrag(event.dataTransfer)) return;
        event.preventDefault();
      }}
      onDragStart={(event) => {
        const target = event.target instanceof HTMLElement ? event.target : undefined;
        if (target?.closest(".ladder-instruction, .ladder-insert-slot, .ladder-editor-button")) {
          return;
        }
        setDragIndex(index);
      }}
      onDrop={(event) => {
        if (hasInstructionDrag(event.dataTransfer)) return;
        event.preventDefault();
        const from = Number(event.dataTransfer.getData(RUNG_DRAG_MIME));
        if (Number.isFinite(from)) moveRung(from, index);
      }}
      onDragStartCapture={(event) => {
        const target = event.target instanceof HTMLElement ? event.target : undefined;
        if (target?.closest(".ladder-instruction, .ladder-insert-slot, .ladder-editor-button")) {
          return;
        }
        event.dataTransfer.setData(RUNG_DRAG_MIME, String(index));
        event.dataTransfer.effectAllowed = "move";
      }}
    >
      <AnimatePresence>
        {deleteConfirm?.targetKind === "rung" && (
          <motion.div
            className="ladder-delete-confirm"
            exit={{ opacity: 0, y: 2, scale: 0.98 }}
            initial={{ opacity: 0, y: 2, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={QUICK_MOTION}
          >
            Press X again to remove empty rung
          </motion.div>
        )}
      </AnimatePresence>
      <div className="select-none px-2 py-2.5 font-mono text-muted-foreground">{rung.number}</div>
      <div className="flex items-center justify-center">
        {validationErrors.length > 0 && (
          <div className="ladder-rung-status-error" title={statusTitle}>
            <X size={14} strokeWidth={2.5} />
          </div>
        )}
      </div>
      <div className="ladder-power-rail" />
      <div className="flex min-w-0 items-start overflow-visible p-0">
        <InstructionRail
          breakpointMap={breakpointMap}
          currentInstructionId={currentInstructionId}
          activeDropTarget={activeDropTarget}
          deleteConfirm={deleteConfirm}
          draggingInstruction={draggingInstruction}
          instructionSources={instructionSources}
          isRoot
          keyboardInsertTarget={keyboardInsertTarget}
          onChange={commitInstructions}
          openInstructionPicker={openInstructionPicker}
          removingInstruction={removingInstruction}
          railPath={[]}
          resolveInstructionRole={resolveInstructionRole}
          rungIndex={index}
          segments={instructions}
          setDraggingInstruction={setDraggingInstruction}
          setHoveredInstruction={setHoveredInstruction}
          selectedTarget={selectedTarget}
          setSelectedTarget={setSelectedTarget}
          settledInstruction={settledInstruction}
          sourceCursor={sourceCursor}
          tagValues={tagValues}
          toggleLocalBreakpoint={toggleLocalBreakpoint}
          style={
            {
              "--ladder-rail-min-width": `${metrics.width}px`,
              "--ladder-rail-min-height": `${metrics.height}px`,
            } as React.CSSProperties
          }
        />
      </div>
      <div className="ladder-power-rail ladder-power-rail-right" />
    </div>
  );
}, areRungEditorPropsEqual);

function areRungEditorPropsEqual(previous: RungEditorProps, next: RungEditorProps): boolean {
  return (
    previous.index === next.index &&
    previous.routineId === next.routineId &&
    previous.resolveInstructionRole === next.resolveInstructionRole &&
    sameOptionalSelectedTarget(previous.selectedTarget, next.selectedTarget) &&
    previous.rung.id === next.rung.id &&
    previous.rung.number === next.rung.number &&
    previous.rung.text === next.rung.text &&
    previous.dragIndex === next.dragIndex &&
    previous.currentInstructionId === next.currentInstructionId &&
    previous.breakpointMap === next.breakpointMap &&
    previous.instructionSources === next.instructionSources &&
    sameOptionalLocation(previous.activeDropTarget, next.activeDropTarget) &&
    sameOptionalLocation(previous.keyboardInsertTarget, next.keyboardInsertTarget) &&
    sameOptionalLocation(previous.removingInstruction, next.removingInstruction) &&
    sameOptionalLocation(previous.settledInstruction, next.settledInstruction) &&
    previous.tagValues === next.tagValues &&
    sameOptionalDeleteConfirm(previous.deleteConfirm, next.deleteConfirm) &&
    sameOptionalInstructionDrag(previous.draggingInstruction, next.draggingInstruction)
  );
}

function InstructionRail({
  activeDropTarget,
  breakpointMap,
  currentInstructionId,
  deleteConfirm,
  draggingInstruction,
  isRoot = false,
  instructionSources,
  keyboardInsertTarget,
  onChange,
  openInstructionPicker,
  removingInstruction,
  railPath,
  resolveInstructionRole,
  rungIndex,
  segments,
  setDraggingInstruction,
  setHoveredInstruction,
  selectedTarget,
  setSelectedTarget,
  settledInstruction,
  sourceCursor,
  tagValues,
  toggleLocalBreakpoint,
  style,
}: {
  activeDropTarget?: InstructionLocation;
  breakpointMap: Record<string, boolean>;
  currentInstructionId?: string;
  deleteConfirm?: DeleteConfirmState;
  draggingInstruction?: InstructionDragPayload;
  isRoot?: boolean;
  instructionSources: InstructionSource[];
  keyboardInsertTarget?: InstructionLocation;
  onChange(segments: RailSegment[]): void;
  openInstructionPicker(target: InstructionLocation, element: HTMLElement | null): void;
  removingInstruction?: InstructionLocation;
  railPath: RailPath;
  resolveInstructionRole: InstructionRoleResolver;
  rungIndex: number;
  segments: RailSegment[];
  setDraggingInstruction(payload: InstructionDragPayload | undefined): void;
  setHoveredInstruction(target: InstructionHoverTarget | undefined): void;
  selectedTarget?: SelectedTarget;
  setSelectedTarget(target: SelectedTarget | undefined): void;
  settledInstruction?: InstructionLocation;
  sourceCursor: { current: number };
  tagValues?: Record<string, string | undefined>;
  toggleLocalBreakpoint(instructionId: string): void;
  style?: React.CSSProperties;
}): React.ReactElement {
  const railRef = React.useRef<HTMLDivElement>(null);
  const sizingContext = React.useMemo<RailSizingContext>(
    () => ({ activeDropTarget, draggingInstruction, keyboardInsertTarget, rungIndex }),
    [activeDropTarget, draggingInstruction, keyboardInsertTarget, rungIndex],
  );
  const metrics = React.useMemo(
    () => measureRail(segments, sizingContext, railPath),
    [railPath, segments, sizingContext],
  );
  const wires = useRailWires(railRef, segments);
  const outputRail = !isRoot && isOutputOnlyRail(segments);
  const rightAlignedStartIndex = rightAlignedSegmentStartIndex(segments, resolveInstructionRole);
  const railStyle = {
    "--ladder-rail-min-width": `${metrics.width}px`,
    "--ladder-rail-min-height": `${metrics.height}px`,
    ...style,
  } as React.CSSProperties;

  return (
    <div
      ref={railRef}
      className={[
        "ladder-network group/network",
        isRoot ? "ladder-network-root" : "ladder-network-branch",
        outputRail ? "ladder-network-output" : "",
        segments.length === 0 ? "ladder-network-empty" : "",
      ].join(" ")}
      data-rail-path={railPath.join(".")}
      data-rung-index={rungIndex}
      data-segment-count={segments.length}
      style={railStyle}
    >
      <svg className="ladder-wire-layer" aria-hidden="true">
        {wires.map((wire, index) => (
          <line key={wireKey(wire, index)} x1={wire.x1} x2={wire.x2} y1={wire.y1} y2={wire.y2} />
        ))}
      </svg>
      <InsertSlot
        activeDropTarget={activeDropTarget}
        draggingInstruction={draggingInstruction}
        index={0}
        keyboardInsertTarget={keyboardInsertTarget}
        openInstructionPicker={openInstructionPicker}
        railPath={railPath}
        rungIndex={rungIndex}
        trailing={segments.length === 0}
      />
      {segments.map((segment, index) => {
        const placementRole = segmentPlacementRole(segment, index, rightAlignedStartIndex);
        const source =
          segment.kind === "instruction"
            ? matchingInstructionSource(segment, instructionSources[sourceCursor.current++])
            : undefined;
        return (
          <React.Fragment key={`${segment.kind}-${index}`}>
            <div
              className={[
                "ladder-step",
                segment.kind === "branch" ? "ladder-step-branch" : "ladder-step-instruction",
                `ladder-step-${placementRole}`,
                placementRole === "action" && index === rightAlignedStartIndex
                  ? "ladder-step-action-start"
                  : "",
              ].join(" ")}
              data-flow-role={placementRole}
            >
              {segment.kind === "instruction" ? (
                <InstructionBlock
                  breakpointEnabled={breakpointMap[source?.id ?? segment.debugId ?? ""] ?? false}
                  current={Boolean(currentInstructionId) && source?.id === currentInstructionId}
                  deleteConfirm={deleteConfirm}
                  draggingInstruction={draggingInstruction}
                  index={index}
                  instruction={segment}
                  railPath={railPath}
                  removingInstruction={removingInstruction}
                  rungIndex={rungIndex}
                  setDraggingInstruction={setDraggingInstruction}
                  setHoveredInstruction={setHoveredInstruction}
                  selectedTarget={selectedTarget}
                  setSelectedTarget={setSelectedTarget}
                  settledInstruction={settledInstruction}
                  source={source}
                  tagValues={tagValues}
                  toggleLocalBreakpoint={toggleLocalBreakpoint}
                  update={(next) => {
                    const updated = [...segments];
                    updated[index] = next;
                    onChange(updated);
                  }}
                />
              ) : (
                <BranchBlock
                  activeDropTarget={activeDropTarget}
                  branch={segment}
                  branchIndex={index}
                  breakpointMap={breakpointMap}
                  currentInstructionId={currentInstructionId}
                  deleteConfirm={deleteConfirm}
                  draggingInstruction={draggingInstruction}
                  instructionSources={instructionSources}
                  keyboardInsertTarget={keyboardInsertTarget}
                  onChange={(laneIndex, children) => {
                    const updated = [...segments];
                    updated[index] = {
                      kind: "branch",
                      lanes: segment.lanes.map((currentLane, currentIndex) =>
                        currentIndex === laneIndex ? children : currentLane,
                      ),
                    };
                    onChange(updated);
                  }}
                  openInstructionPicker={openInstructionPicker}
                  parentRailPath={railPath}
                  removingInstruction={removingInstruction}
                  resolveInstructionRole={resolveInstructionRole}
                  rungIndex={rungIndex}
                  setDraggingInstruction={setDraggingInstruction}
                  setHoveredInstruction={setHoveredInstruction}
                  selectedTarget={selectedTarget}
                  setSelectedTarget={setSelectedTarget}
                  settledInstruction={settledInstruction}
                  sourceCursor={sourceCursor}
                  tagValues={tagValues}
                  toggleLocalBreakpoint={toggleLocalBreakpoint}
                />
              )}
            </div>
            <InsertSlot
              activeDropTarget={activeDropTarget}
              draggingInstruction={draggingInstruction}
              index={index + 1}
              keyboardInsertTarget={keyboardInsertTarget}
              openInstructionPicker={openInstructionPicker}
              railPath={railPath}
              rungIndex={rungIndex}
              trailing={index === segments.length - 1}
            />
          </React.Fragment>
        );
      })}
    </div>
  );
}

function BranchBlock({
  activeDropTarget,
  branch,
  branchIndex,
  breakpointMap,
  currentInstructionId,
  deleteConfirm,
  draggingInstruction,
  instructionSources,
  keyboardInsertTarget,
  onChange,
  openInstructionPicker,
  parentRailPath,
  removingInstruction,
  resolveInstructionRole,
  rungIndex,
  setDraggingInstruction,
  setHoveredInstruction,
  selectedTarget,
  setSelectedTarget,
  settledInstruction,
  sourceCursor,
  tagValues,
  toggleLocalBreakpoint,
}: {
  activeDropTarget?: InstructionLocation;
  branch: BranchSegment;
  branchIndex: number;
  breakpointMap: Record<string, boolean>;
  currentInstructionId?: string;
  deleteConfirm?: DeleteConfirmState;
  draggingInstruction?: InstructionDragPayload;
  instructionSources: InstructionSource[];
  keyboardInsertTarget?: InstructionLocation;
  onChange(laneIndex: number, children: RailSegment[]): void;
  openInstructionPicker(target: InstructionLocation, element: HTMLElement | null): void;
  parentRailPath: RailPath;
  removingInstruction?: InstructionLocation;
  resolveInstructionRole: InstructionRoleResolver;
  rungIndex: number;
  setDraggingInstruction(payload: InstructionDragPayload | undefined): void;
  setHoveredInstruction(target: InstructionHoverTarget | undefined): void;
  selectedTarget?: SelectedTarget;
  setSelectedTarget(target: SelectedTarget | undefined): void;
  settledInstruction?: InstructionLocation;
  sourceCursor: { current: number };
  tagValues?: Record<string, string | undefined>;
  toggleLocalBreakpoint(instructionId: string): void;
}): React.ReactElement {
  const branchRef = React.useRef<HTMLDivElement>(null);
  const wires = useBranchWires(branchRef, branch.lanes);
  const branchPath = React.useMemo(
    () => [...parentRailPath, branchIndex],
    [branchIndex, parentRailPath],
  );
  const branchLocation = React.useMemo<InstructionLocation>(
    () => ({ rungIndex, railPath: [...parentRailPath], index: branchIndex }),
    [branchIndex, parentRailPath, rungIndex],
  );
  const sizingContext = React.useMemo<RailSizingContext>(
    () => ({ activeDropTarget, draggingInstruction, keyboardInsertTarget, rungIndex }),
    [activeDropTarget, draggingInstruction, keyboardInsertTarget, rungIndex],
  );
  const branchMetrics = React.useMemo(
    () => measureBranch(branch, sizingContext, branchPath),
    [branch, branchPath, sizingContext],
  );
  const branchDeletePending = Boolean(
    deleteConfirm?.targetKind === "branch" && sameLocation(deleteConfirm, branchLocation),
  );

  return (
    <div
      ref={branchRef}
      className={["ladder-branch", branchDeletePending ? "ladder-branch-delete-pending" : ""].join(
        " ",
      )}
      data-branch-index={branchIndex}
      data-rail-path={parentRailPath.join(".")}
      data-rung-index={rungIndex}
      style={
        {
          "--ladder-branch-min-width": `${branchMetrics.width}px`,
          "--ladder-branch-min-height": `${branchMetrics.height}px`,
        } as React.CSSProperties
      }
    >
      <AnimatePresence>
        {branchDeletePending ? (
          <motion.div
            className="ladder-branch-delete-confirm"
            exit={{ opacity: 0, y: 2, scale: 0.98 }}
            initial={{ opacity: 0, y: 2, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={QUICK_MOTION}
          >
            Press X again to remove empty branch
          </motion.div>
        ) : null}
      </AnimatePresence>
      <svg className="ladder-branch-wire-layer" aria-hidden="true">
        {wires.map((wire, index) => (
          <line key={wireKey(wire, index)} x1={wire.x1} x2={wire.x2} y1={wire.y1} y2={wire.y2} />
        ))}
      </svg>
      {branch.lanes.map((lane, laneIndex) => {
        const laneDeletePending = Boolean(
          deleteConfirm?.targetKind === "branchLane" &&
          deleteConfirm.laneIndex === laneIndex &&
          sameLocation(deleteConfirm, branchLocation),
        );
        return (
          <div
            className={[
              "ladder-branch-lane",
              laneDeletePending ? "ladder-branch-lane-delete-pending" : "",
            ].join(" ")}
            data-branch-lane-index={laneIndex}
            key={laneIndex}
            style={
              {
                "--ladder-lane-min-height": `${
                  measureRail(lane, sizingContext, [...branchPath, laneIndex]).height
                }px`,
              } as React.CSSProperties
            }
          >
            <AnimatePresence>
              {laneDeletePending ? (
                <motion.div
                  className="ladder-branch-lane-delete-confirm"
                  exit={{ opacity: 0, y: 2, scale: 0.98 }}
                  initial={{ opacity: 0, y: 2, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={QUICK_MOTION}
                >
                  Press X again to remove empty branch rung
                </motion.div>
              ) : null}
            </AnimatePresence>
            <InstructionRail
              activeDropTarget={activeDropTarget}
              breakpointMap={breakpointMap}
              currentInstructionId={currentInstructionId}
              deleteConfirm={deleteConfirm}
              draggingInstruction={draggingInstruction}
              instructionSources={instructionSources}
              keyboardInsertTarget={keyboardInsertTarget}
              onChange={(children) => onChange(laneIndex, children)}
              openInstructionPicker={openInstructionPicker}
              removingInstruction={removingInstruction}
              railPath={[...parentRailPath, branchIndex, laneIndex]}
              resolveInstructionRole={resolveInstructionRole}
              rungIndex={rungIndex}
              segments={lane}
              setDraggingInstruction={setDraggingInstruction}
              setHoveredInstruction={setHoveredInstruction}
              selectedTarget={selectedTarget}
              setSelectedTarget={setSelectedTarget}
              settledInstruction={settledInstruction}
              sourceCursor={sourceCursor}
              tagValues={tagValues}
              toggleLocalBreakpoint={toggleLocalBreakpoint}
            />
          </div>
        );
      })}
    </div>
  );
}

function InsertSlot({
  activeDropTarget,
  draggingInstruction,
  index,
  keyboardInsertTarget,
  openInstructionPicker,
  railPath,
  rungIndex,
  trailing = false,
}: {
  activeDropTarget?: InstructionLocation;
  draggingInstruction?: InstructionDragPayload;
  index: number;
  keyboardInsertTarget?: InstructionLocation;
  openInstructionPicker(target: InstructionLocation, element: HTMLElement | null): void;
  railPath: RailPath;
  rungIndex: number;
  trailing?: boolean;
}): React.ReactElement {
  const ref = React.useRef<HTMLButtonElement>(null);
  const location = React.useMemo<InstructionLocation>(
    () => ({ rungIndex, railPath: [...railPath], index }),
    [index, railPath, rungIndex],
  );
  const rawActive = Boolean(activeDropTarget && sameLocation(activeDropTarget, location));
  const active = rawActive;
  const temporary = Boolean(keyboardInsertTarget && sameLocation(keyboardInsertTarget, location));
  const previewWidth =
    draggingInstruction?.width ??
    (temporary ? KEYBOARD_INSERT_PREVIEW_WIDTH : INLINE_INSTRUCTION_WIDTH);
  const previewHeight = Math.min(draggingInstruction?.height ?? INLINE_INSTRUCTION_HEIGHT, 74);
  const dragReceiving = Boolean(active && draggingInstruction);
  const receiving = Boolean(dragReceiving || temporary);
  const reservedWidth = getInsertReservedWidth(previewWidth);

  return (
    <div
      className={[
        "ladder-insert-space",
        temporary ? "ladder-insert-space-receiving" : "",
        dragReceiving ? "ladder-insert-space-drag-target" : "",
        temporary ? "ladder-insert-slot-temporary" : "",
        trailing ? "ladder-insert-space-trailing" : "",
      ].join(" ")}
      style={
        {
          "--ladder-preview-width": `${previewWidth}px`,
          "--ladder-preview-height": `${previewHeight}px`,
          "--ladder-reserved-width": `${reservedWidth}px`,
        } as React.CSSProperties
      }
    >
      <Button
        ref={ref}
        aria-label="Insert instruction"
        className={[
          "ladder-insert-slot",
          active || temporary ? "ladder-insert-slot-active" : "",
        ].join(" ")}
        data-insert-index={index}
        data-rail-path={railPath.join(".")}
        data-rung-index={rungIndex}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          openInstructionPicker(location, ref.current);
        }}
        type="button"
        variant="ghost"
      >
        <span className="ladder-insert-slot-line" aria-hidden="true" />
        <span className="ladder-insert-affordance" aria-hidden="true">
          <Plus size={12} strokeWidth={2} />
        </span>
      </Button>
      <AnimatePresence>
        {receiving ? (
          <motion.span
            aria-hidden="true"
            className={["ladder-drop-preview", temporary ? "ladder-drop-preview-empty" : ""].join(
              " ",
            )}
            exit={{ opacity: 0, scale: 0.96 }}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={QUICK_MOTION}
          >
            {draggingInstruction?.instruction.mnemonic ?? "Add instruction"}
          </motion.span>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function useRailWires(
  railRef: React.RefObject<HTMLDivElement | null>,
  segments: RailSegment[],
): WireSegment[] {
  const [wires, setWires] = React.useState<WireSegment[]>([]);

  React.useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return;

    let animationFrame = 0;

    function measure(): void {
      animationFrame = 0;
      const currentRail = railRef.current;
      if (!currentRail) return;

      const railRect = currentRail.getBoundingClientRect();
      const stepElements = Array.from(currentRail.children).filter((child) =>
        child.classList.contains("ladder-step"),
      );
      const nextWires: WireSegment[] = [];
      let cursorX = 0;
      const railY = RAIL_Y;

      for (const step of stepElements) {
        const target = Array.from(step.children).find(
          (child) =>
            child.classList.contains("ladder-instruction") ||
            child.classList.contains("ladder-branch"),
        );
        if (!target) continue;

        const visibleTarget =
          target instanceof HTMLElement
            ? (target.querySelector(".ladder-symbol-box") ?? target)
            : target;
        const targetRect = visibleTarget.getBoundingClientRect();
        const left = Math.max(0, targetRect.left - railRect.left);
        const right = Math.min(currentRail.clientWidth, targetRect.right - railRect.left);

        if (target.classList.contains("ladder-instruction-inline")) {
          const center = (left + right) / 2;
          const iconHalfWidth = INLINE_ICON_WIDTH / 2;
          const wireEnd = Math.max(0, center - iconHalfWidth);
          if (wireEnd > cursorX) {
            nextWires.push({ x1: cursorX, y1: railY, x2: wireEnd, y2: railY });
          }
          cursorX = Math.max(cursorX, Math.min(currentRail.clientWidth, center + iconHalfWidth));
          continue;
        }

        if (left > cursorX) {
          nextWires.push({ x1: cursorX, y1: railY, x2: left, y2: railY });
        }

        cursorX = Math.max(cursorX, right);
      }

      if (currentRail.clientWidth > cursorX) {
        nextWires.push({ x1: cursorX, y1: railY, x2: currentRail.clientWidth, y2: railY });
      }

      setWires((current) => {
        const deduped = dedupeWires(nextWires);
        return sameWireSegments(current, deduped) ? current : deduped;
      });
    }

    function scheduleMeasure(): void {
      if (animationFrame) return;
      animationFrame = window.requestAnimationFrame(measure);
    }

    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(rail);
    for (const child of Array.from(rail.children)) observer.observe(child);
    scheduleMeasure();

    return () => {
      observer.disconnect();
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [railRef, segments]);

  return wires;
}

function useBranchWires(
  branchRef: React.RefObject<HTMLDivElement | null>,
  lanes: RailSegment[][],
): WireSegment[] {
  const [wires, setWires] = React.useState<WireSegment[]>([]);

  React.useLayoutEffect(() => {
    const branch = branchRef.current;
    if (!branch) return;

    let animationFrame = 0;

    function measure(): void {
      animationFrame = 0;
      const currentBranch = branchRef.current;
      if (!currentBranch) return;

      const branchRect = currentBranch.getBoundingClientRect();
      const laneElements = Array.from(currentBranch.children).filter((child) =>
        child.classList.contains("ladder-branch-lane"),
      );
      const railYs = laneElements.map((lane) => {
        const laneRect = lane.getBoundingClientRect();
        return laneRect.top - branchRect.top + RAIL_Y;
      });

      if (railYs.length < 2) {
        setWires([]);
        return;
      }

      const firstY = railYs[0] ?? RAIL_Y;
      const lastY = railYs[railYs.length - 1] ?? firstY;
      const rightX = currentBranch.clientWidth;
      if (rightX <= 0) return;

      setWires((current) => {
        const deduped = dedupeWires([
          { x1: 0, y1: firstY, x2: 0, y2: lastY },
          { x1: rightX, y1: firstY, x2: rightX, y2: lastY },
        ]);
        return sameWireSegments(current, deduped) ? current : deduped;
      });
    }

    function scheduleMeasure(): void {
      if (animationFrame) return;
      animationFrame = window.requestAnimationFrame(measure);
    }

    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(branch);
    for (const child of Array.from(branch.children)) observer.observe(child);
    scheduleMeasure();

    return () => {
      observer.disconnect();
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [branchRef, lanes]);

  return wires;
}

function dedupeWires(wires: WireSegment[]): WireSegment[] {
  const seen = new Set<string>();
  const deduped: WireSegment[] = [];
  for (const wire of wires) {
    if (
      Math.round(wire.x1) === Math.round(wire.x2) &&
      Math.round(wire.y1) === Math.round(wire.y2)
    ) {
      continue;
    }
    const normalized =
      wire.x1 < wire.x2 || wire.y1 < wire.y2
        ? wire
        : { x1: wire.x2, y1: wire.y2, x2: wire.x1, y2: wire.y1 };
    const key = [
      Math.round(normalized.x1),
      Math.round(normalized.y1),
      Math.round(normalized.x2),
      Math.round(normalized.y2),
    ].join(":");
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(wire);
  }
  return deduped;
}

function sameWireSegments(left: WireSegment[], right: WireSegment[]): boolean {
  return (
    left.length === right.length &&
    left.every((wire, index) => {
      const other = right[index];
      return (
        other !== undefined &&
        Math.round(wire.x1) === Math.round(other.x1) &&
        Math.round(wire.y1) === Math.round(other.y1) &&
        Math.round(wire.x2) === Math.round(other.x2) &&
        Math.round(wire.y2) === Math.round(other.y2)
      );
    })
  );
}

function wireKey(wire: WireSegment, index: number): string {
  return [
    index,
    Math.round(wire.x1),
    Math.round(wire.y1),
    Math.round(wire.x2),
    Math.round(wire.y2),
  ].join(":");
}

function InstructionBlock({
  breakpointEnabled,
  current,
  deleteConfirm,
  draggingInstruction,
  index,
  instruction,
  railPath,
  removingInstruction,
  rungIndex,
  setDraggingInstruction,
  setHoveredInstruction,
  selectedTarget,
  setSelectedTarget,
  settledInstruction,
  source,
  tagValues,
  toggleLocalBreakpoint,
  update,
}: {
  breakpointEnabled: boolean;
  current: boolean;
  deleteConfirm?: DeleteConfirmState;
  draggingInstruction?: InstructionDragPayload;
  index: number;
  instruction: InstructionSegment;
  railPath: RailPath;
  removingInstruction?: InstructionLocation;
  rungIndex: number;
  setDraggingInstruction(payload: InstructionDragPayload | undefined): void;
  setHoveredInstruction(target: InstructionHoverTarget | undefined): void;
  selectedTarget?: SelectedTarget;
  setSelectedTarget(target: SelectedTarget | undefined): void;
  settledInstruction?: InstructionLocation;
  source?: InstructionSource;
  tagValues?: Record<string, string | undefined>;
  toggleLocalBreakpoint(instructionId: string): void;
  update(instruction: InstructionSegment): void;
}): React.ReactElement {
  const [isEditing, setIsEditing] = React.useState(false);
  const [editingOperandIndex, setEditingOperandIndex] = React.useState(0);
  const blockRef = React.useRef<HTMLDivElement>(null);
  const dragActivationTimeoutRef = React.useRef<number | undefined>(undefined);
  const Renderer = getInstructionRenderer(instruction.mnemonic);
  const isBoxInstruction = !hasInstructionIcon(instruction.mnemonic);
  const metrics = measureInstruction(instruction, isEditing);
  const location = React.useMemo<InstructionLocation>(
    () => ({ rungIndex, railPath: [...railPath], index }),
    [index, railPath, rungIndex],
  );
  const pendingDelete = Boolean(
    deleteConfirm?.targetKind === "instruction" && sameLocation(deleteConfirm, location),
  );
  const isRemoving = Boolean(removingInstruction && sameLocation(removingInstruction, location));
  const selected = Boolean(
    selectedTarget?.kind === "instruction" && sameLocation(selectedTarget.location, location),
  );
  const isDragSource = Boolean(
    draggingInstruction && sameLocation(draggingInstruction.source, location),
  );
  const isSettled = Boolean(settledInstruction && sameLocation(settledInstruction, location));
  const boxBodyWidth = isBoxInstruction ? measureBoxBodyWidth(instruction, isEditing) : 0;
  const instructionStyle = {
    "--ladder-drag-width": `${metrics.width}px`,
    "--ladder-drag-height": `${Math.min(metrics.height, 84)}px`,
    ...(isBoxInstruction
      ? {
          "--ladder-box-width": `${boxBodyWidth}px`,
          "--ladder-box-min-height": `${metrics.height}px`,
          "--ladder-box-label-width": `${measureBoxLabelWidth(instruction)}px`,
          "--ladder-box-output-gap": `${BOX_OUTPUT_GAP}px`,
          "--ladder-box-output-top": `${BOX_OUTPUT_TOP}px`,
          "--ladder-box-output-width": `${measureBoxOutputListWidth(instruction)}px`,
        }
      : {}),
  } as React.CSSProperties;

  React.useEffect(() => {
    if (!current) return;
    blockRef.current?.scrollIntoView({ block: "center", inline: "center" });
  }, [current]);
  React.useEffect(
    () => () => {
      if (dragActivationTimeoutRef.current !== undefined) {
        window.clearTimeout(dragActivationTimeoutRef.current);
      }
    },
    [],
  );

  function toggleBreakpoint(): void {
    const instructionId = source?.id ?? instruction.debugId;
    if (!instructionId) return;
    toggleLocalBreakpoint(instructionId);
    vscodeApi.postMessage({
      type: "toggleBreakpoint",
      instructionId,
      sourceUri: source?.sourceUri,
      line: source?.line,
    });
  }

  function startEditing(target: EventTarget | null): void {
    if (instruction.operands.length === 0 && hasInstructionIcon(instruction.mnemonic)) return;
    setEditingOperandIndex(clickedOperandIndex(target) ?? 0);
    setIsEditing(true);
  }

  const actions = (
    <span
      className="ladder-instruction-actions"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onMouseDown={(event) => {
        event.stopPropagation();
      }}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
    >
      <Button
        aria-label={
          breakpointEnabled ? "Remove instruction breakpoint" : "Add instruction breakpoint"
        }
        className={[
          "ladder-breakpoint-button",
          breakpointEnabled ? "ladder-breakpoint-button-enabled" : "",
        ].join(" ")}
        draggable={false}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          toggleBreakpoint();
        }}
        onDragStart={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
        }}
        onMouseDown={(event) => {
          event.stopPropagation();
        }}
        onPointerDown={(event) => {
          event.stopPropagation();
        }}
        title={source?.id}
        type="button"
        variant="ghost"
      />
    </span>
  );

  return (
    <div
      ref={blockRef}
      className={[
        "ladder-instruction group/instruction",
        isBoxInstruction ? "ladder-instruction-box" : "ladder-instruction-inline",
        current ? "ladder-instruction-current" : "",
        isDragSource ? "ladder-instruction-drag-source" : "",
        isRemoving ? "ladder-instruction-removing" : "",
        isSettled ? "ladder-instruction-move-settled" : "",
        pendingDelete ? "ladder-instruction-delete-pending" : "",
        selected ? "ladder-instruction-selected" : "",
      ].join(" ")}
      data-current-instruction={current ? "true" : undefined}
      data-instruction-index={index}
      data-rail-path={railPath.join(".")}
      data-rung-index={rungIndex}
      style={instructionStyle}
      draggable={!isRemoving}
      onClick={(event) => {
        if ((event.target as HTMLElement | null)?.closest("button, input")) return;
        if (selected) {
          startEditing(event.target);
          return;
        }
        setSelectedTarget({
          kind: "instruction",
          location: cloneLocation(location),
          text: serializeSegments([stripDebugFields(instruction)]),
        });
      }}
      onPointerEnter={() =>
        setHoveredInstruction({
          ...cloneLocation(location),
          element: blockRef.current,
          instruction,
        })
      }
      onPointerLeave={() => setHoveredInstruction(undefined)}
      onDragStartCapture={(event: React.DragEvent<HTMLDivElement>) => {
        event.stopPropagation();
        const payload: InstructionDragPayload = {
          kind: "instruction",
          dragId: `${locationKey(location)}:${Date.now()}`,
          source: cloneLocation(location),
          instruction: stripDebugFields(instruction),
          width: metrics.width,
          height: metrics.height,
        };
        event.dataTransfer.setData(INSTRUCTION_DRAG_MIME, JSON.stringify(payload));
        event.dataTransfer.effectAllowed = "move";
        const dragImage = createInstructionDragImage(instruction, metrics);
        document.body.appendChild(dragImage);
        event.dataTransfer.setDragImage(
          dragImage,
          Math.min(metrics.width / 2, 96),
          Math.min(metrics.height / 2, 42),
        );
        window.setTimeout(() => dragImage.remove(), 0);
        dragActivationTimeoutRef.current = window.setTimeout(() => {
          dragActivationTimeoutRef.current = undefined;
          setDraggingInstruction(payload);
        }, 0);
      }}
      onDragEndCapture={(event: React.DragEvent<HTMLDivElement>) => {
        event.stopPropagation();
        if (dragActivationTimeoutRef.current !== undefined) {
          window.clearTimeout(dragActivationTimeoutRef.current);
          dragActivationTimeoutRef.current = undefined;
        }
        setDraggingInstruction(undefined);
      }}
    >
      <AnimatePresence>
        {pendingDelete && (
          <motion.div
            className="ladder-delete-confirm"
            exit={{ opacity: 0, y: 2, scale: 0.98 }}
            initial={{ opacity: 0, y: 2, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={QUICK_MOTION}
          >
            Press X again to confirm
          </motion.div>
        )}
      </AnimatePresence>
      <motion.div
        className="ladder-instruction-content"
        animate={isRemoving ? { opacity: 0, scale: 0.82, y: 4 } : { opacity: 1, scale: 1, y: 0 }}
        transition={QUICK_MOTION}
      >
        <Renderer
          actions={actions}
          editingOperandIndex={editingOperandIndex}
          instruction={instruction}
          isEditing={isEditing}
          onCancel={() => setIsEditing(false)}
          onCommit={(next) => {
            setIsEditing(false);
            update(next);
          }}
          onOpenSource={() => {
            if (!source) return;
            vscodeApi.postMessage({ type: "openRung", instructionId: source.id });
          }}
          onStartEdit={() => startEditing(blockRef.current)}
          source={source}
          tagValues={tagValues}
        />
      </motion.div>
    </div>
  );
}

function updateRailAtPath(
  root: RailSegment[],
  railPath: RailPath,
  update: (rail: RailSegment[]) => RailSegment[],
): RailSegment[] | undefined {
  if (railPath.length === 0) return update(root);

  const [branchIndex, laneIndex, ...rest] = railPath;
  if (branchIndex === undefined || laneIndex === undefined) return undefined;
  const branch = root[branchIndex];
  if (!branch || branch.kind !== "branch") return undefined;
  const lane = branch.lanes[laneIndex];
  if (!lane) return undefined;

  const nextLane = updateRailAtPath(lane, rest, update);
  if (!nextLane) return undefined;

  return root.map((segment, index) =>
    index === branchIndex
      ? {
          ...branch,
          lanes: branch.lanes.map((currentLane, currentIndex) =>
            currentIndex === laneIndex ? nextLane : currentLane,
          ),
        }
      : segment,
  );
}

function insertAtRail(rail: RailSegment[], index: number, segment: RailSegment): RailSegment[] {
  const next = [...rail];
  next.splice(clamp(index, 0, rail.length), 0, segment);
  return next;
}

function createEmptyBranch(): BranchSegment {
  return { kind: "branch", lanes: [[], []] };
}

function getBranchAtPath(
  root: RailSegment[],
  target: InstructionLocation,
): BranchSegment | undefined {
  let rail = root;
  for (let index = 0; index < target.railPath.length; index += 2) {
    const branchIndex = target.railPath[index];
    const laneIndex = target.railPath[index + 1];
    if (branchIndex === undefined || laneIndex === undefined) return undefined;
    const branch = rail[branchIndex];
    if (!branch || branch.kind !== "branch") return undefined;
    const lane = branch.lanes[laneIndex];
    if (!lane) return undefined;
    rail = lane;
  }

  const branch = rail[target.index];
  return branch?.kind === "branch" ? branch : undefined;
}

function branchHasContent(branch: BranchSegment): boolean {
  return branch.lanes.some((lane) => lane.some(segmentHasContent));
}

function segmentHasContent(segment: RailSegment): boolean {
  return segment.kind === "instruction" || branchHasContent(segment);
}

function segmentHasRungContent(segment: RailSegment): boolean {
  if (segment.kind === "branch") return branchHasRungContent(segment);
  return segment.mnemonic.toUpperCase() !== "NOP";
}

function branchHasRungContent(branch: BranchSegment): boolean {
  return branch.lanes.some((lane) => lane.some(segmentHasRungContent));
}

function adjustTargetAfterRemoval(
  target: InstructionLocation,
  source: InstructionLocation,
): InstructionLocation {
  const adjusted = cloneLocation(target);
  if (source.rungIndex !== target.rungIndex) return adjusted;

  if (sameRailPath(source.railPath, target.railPath)) {
    adjusted.index = source.index < target.index ? target.index - 1 : target.index;
    return adjusted;
  }

  if (isRailPathAncestor(source.railPath, target.railPath)) {
    const branchIndexPosition = source.railPath.length;
    const branchIndex = adjusted.railPath[branchIndexPosition];
    if (branchIndex !== undefined && source.index < branchIndex) {
      adjusted.railPath[branchIndexPosition] = branchIndex - 1;
    }
  }

  return adjusted;
}

function stripDebugFields(instruction: InstructionSegment): InstructionSegment {
  return {
    kind: "instruction",
    mnemonic: instruction.mnemonic,
    operands: [...instruction.operands],
  };
}

function serializeRootSegments(segments: RailSegment[]): string {
  return `${serializeSegments(segments)};`;
}

function cloneLocation(location: InstructionLocation): InstructionLocation {
  return { ...location, railPath: [...location.railPath] };
}

function sameDraftTexts(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((draft, index) => draft === right[index]);
}

function sameBreakpointMap(left: Record<string, boolean>, right: Record<string, boolean>): boolean {
  const leftEntries = Object.entries(left).filter(([, enabled]) => enabled);
  const rightEntries = Object.entries(right).filter(([, enabled]) => enabled);
  return (
    leftEntries.length === rightEntries.length &&
    leftEntries.every(([instructionId]) => right[instructionId] === true)
  );
}

function matchingInstructionSource(
  segment: InstructionSegment,
  source: InstructionSource | undefined,
): InstructionSource | undefined {
  return source && source.id === segment.debugId ? source : undefined;
}

function sameLocation(left: InstructionLocation, right: InstructionLocation): boolean {
  return (
    left.rungIndex === right.rungIndex &&
    left.index === right.index &&
    sameRailPath(left.railPath, right.railPath)
  );
}

function sameOptionalLocation(
  left: InstructionLocation | undefined,
  right: InstructionLocation | undefined,
): boolean {
  if (!left || !right) return left === right;
  return sameLocation(left, right);
}

function sameOptionalDeleteConfirm(
  left: DeleteConfirmState | undefined,
  right: DeleteConfirmState | undefined,
): boolean {
  if (!left || !right) return left === right;
  return (
    left.targetKind === right.targetKind &&
    left.laneIndex === right.laneIndex &&
    left.expiresAt === right.expiresAt &&
    sameLocation(left, right)
  );
}

function sameOptionalInstructionDrag(
  left: InstructionDragPayload | undefined,
  right: InstructionDragPayload | undefined,
): boolean {
  if (!left || !right) return left === right;
  return (
    left.dragId === right.dragId &&
    left.width === right.width &&
    left.height === right.height &&
    sameLocation(left.source, right.source)
  );
}

function sameOptionalSelectedTarget(
  left: SelectedTarget | undefined,
  right: SelectedTarget | undefined,
): boolean {
  if (!left || !right) return left === right;
  if (left.kind !== right.kind || left.text !== right.text) return false;
  if (left.kind === "rung" && right.kind === "rung") return left.rungIndex === right.rungIndex;
  if (left.kind === "instruction" && right.kind === "instruction") {
    return sameLocation(left.location, right.location);
  }
  return false;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

function selectedInstructionTarget(
  target: SelectedTarget | undefined,
): { mnemonic: string; operands: string[] } | undefined {
  if (target?.kind !== "instruction") return undefined;
  const [segment] = parseRailSegments(stripTerminator(target.text), "", "", "");
  if (!segment || segment.kind !== "instruction") return undefined;
  return { mnemonic: segment.mnemonic, operands: segment.operands };
}

function isNoopInstructionMove(
  payload: InstructionDragPayload,
  target: InstructionLocation,
): boolean {
  const source = payload.source;
  return (
    source.rungIndex === target.rungIndex &&
    sameRailPath(source.railPath, target.railPath) &&
    (target.index === source.index || target.index === source.index + 1)
  );
}

function sameRailPath(left: RailPath, right: RailPath): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function isRailPathAncestor(parent: RailPath, child: RailPath): boolean {
  return parent.length < child.length && parent.every((value, index) => value === child[index]);
}

function locationKey(location: InstructionLocation): string {
  return `${location.rungIndex}:${location.railPath.join(".")}:${location.index}`;
}

function buildRailGeometryForPoint(root: HTMLElement, point: PointerPoint): RailGeometry[] {
  const rungElement = rungElementAtPoint(root, point);
  return rungElement ? buildRailGeometry(rungElement) : [];
}

function rungElementAtPoint(root: HTMLElement, point: PointerPoint): HTMLElement | undefined {
  for (const element of document.elementsFromPoint(point.x, point.y)) {
    if (!(element instanceof HTMLElement)) continue;
    const rung = element.closest<HTMLElement>(".ladder-rung-editor[data-rung-index]");
    if (rung && root.contains(rung)) return rung;
  }
  return undefined;
}

function closestRungIndex(point: PointerPoint | undefined): number | undefined {
  const root = document.querySelector<HTMLElement>(".ladder-workspace");
  if (!root || !point) return undefined;
  const rung = rungElementAtPoint(root, point);
  const index = Number(rung?.dataset.rungIndex);
  return Number.isFinite(index) ? index : undefined;
}

function buildRailGeometry(rungElement: HTMLElement): RailGeometry[] {
  return Array.from(rungElement.querySelectorAll<HTMLElement>(".ladder-network"))
    .map(readRailGeometry)
    .filter((geometry): geometry is RailGeometry => Boolean(geometry));
}

function readRailGeometry(rail: HTMLElement): RailGeometry | undefined {
  const rungIndex = Number(rail.dataset.rungIndex);
  const segmentCount = Number(rail.dataset.segmentCount);
  const railPath = parseRailPath(rail.dataset.railPath ?? "");
  if (!Number.isFinite(rungIndex) || !Number.isFinite(segmentCount) || !railPath) {
    return undefined;
  }

  const rect = rail.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return undefined;

  return {
    area: rect.width * rect.height,
    bounds: domRectToBounds(rect),
    element: rail,
    railPath,
    rungIndex,
    segmentCount,
    slots: directInsertSlots(rail),
    steps: directRailTargets(rail),
  };
}

function insertCandidateForRailGeometry(
  rail: RailGeometry,
  point: PointerPoint,
): InsertTargetCandidate | undefined {
  const railY = rail.bounds.top + RAIL_Y;
  const verticalDistance = Math.abs(point.y - railY);
  const horizontalDistance =
    point.x < rail.bounds.left
      ? rail.bounds.left - point.x
      : point.x > rail.bounds.right
        ? point.x - rail.bounds.right
        : 0;
  const insideRail =
    point.x >= rail.bounds.left &&
    point.x <= rail.bounds.right &&
    point.y >= rail.bounds.top &&
    point.y <= rail.bounds.bottom;
  const inHotBand =
    point.y >= rail.bounds.top &&
    point.y <= rail.bounds.bottom &&
    point.x >= rail.bounds.left - RAIL_HIT_X_MARGIN &&
    point.x <= rail.bounds.right + RAIL_HIT_X_MARGIN &&
    verticalDistance <= RAIL_HIT_Y_TOLERANCE;

  const index = nearestInsertIndex(point.x, rail.steps, rail.segmentCount);
  const slot = rail.slots.find(
    (currentSlot) =>
      currentSlot.index === index && sameRailPath(currentSlot.railPath, rail.railPath),
  );
  const anchorX = insertionAnchorX(rail.bounds, rail.steps, index);

  return {
    anchorX,
    area: rail.area,
    boundsDistance: distanceToBounds(point, expandBounds(rail.bounds, RAIL_HIT_X_MARGIN)),
    depth: rail.railPath.length,
    element: slot?.element ?? rail.element,
    horizontalDistance,
    inHotBand,
    insideRail,
    railY,
    slotDistance: Math.abs(point.x - anchorX),
    target: { rungIndex: rail.rungIndex, railPath: rail.railPath, index },
    verticalDistance,
  };
}

function compareInsertTargetCandidates(
  left: InsertTargetCandidate,
  right: InsertTargetCandidate,
): number {
  if (left.inHotBand !== right.inHotBand) return left.inHotBand ? -1 : 1;
  if (left.insideRail !== right.insideRail) return left.insideRail ? -1 : 1;
  if (left.verticalDistance !== right.verticalDistance) {
    return left.verticalDistance - right.verticalDistance;
  }
  if (left.horizontalDistance !== right.horizontalDistance) {
    return left.horizontalDistance - right.horizontalDistance;
  }
  if (left.depth !== right.depth) return right.depth - left.depth;
  if (left.slotDistance !== right.slotDistance) return left.slotDistance - right.slotDistance;
  if (left.boundsDistance !== right.boundsDistance)
    return left.boundsDistance - right.boundsDistance;
  return left.area - right.area;
}

function directRailTargets(rail: HTMLElement): RailStepGeometry[] {
  return Array.from(rail.children)
    .filter((child): child is HTMLElement => child instanceof HTMLElement)
    .filter((child) => child.classList.contains("ladder-step"))
    .map((step) =>
      Array.from(step.children).find(
        (child): child is HTMLElement =>
          child instanceof HTMLElement &&
          (child.classList.contains("ladder-instruction") ||
            child.classList.contains("ladder-branch")),
      ),
    )
    .filter((target): target is HTMLElement => Boolean(target))
    .map((target) => {
      const rect = target.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width };
    });
}

function directInsertSlots(rail: HTMLElement): InsertSlotGeometry[] {
  return Array.from(rail.children)
    .filter((child): child is HTMLElement => child instanceof HTMLElement)
    .filter((child) => child.classList.contains("ladder-insert-space"))
    .map((space) => space.querySelector<HTMLElement>(".ladder-insert-slot"))
    .filter((slot): slot is HTMLElement => Boolean(slot))
    .map((element) => {
      const location = locationFromElement(element);
      return location ? { element, index: location.index, railPath: location.railPath } : undefined;
    })
    .filter((slot): slot is InsertSlotGeometry => Boolean(slot));
}

function nearestInsertIndex(
  pointX: number,
  targets: RailStepGeometry[],
  segmentCount: number,
): number {
  if (targets.length === 0) return 0;

  for (let index = 0; index < targets.length; index++) {
    const target = targets[index];
    if (!target) continue;
    if (pointX < target.left + target.width / 2) return clamp(index, 0, segmentCount);
  }

  return clamp(targets.length, 0, segmentCount);
}

function insertionAnchorX(
  bounds: { bottom: number; left: number; right: number; top: number },
  targets: RailStepGeometry[],
  index: number,
): number {
  const previous = targets[index - 1];
  const next = targets[index];
  if (previous && next) return (previous.right + next.left) / 2;
  if (next) return next.left;
  if (previous) return previous.right;
  return bounds.left;
}

function locationFromElement(element: HTMLElement): InstructionLocation | undefined {
  const rungIndex = Number(element.dataset.rungIndex);
  const index = Number(element.dataset.insertIndex);
  if (!Number.isFinite(rungIndex) || !Number.isFinite(index)) return undefined;
  const railPath = parseRailPath(element.dataset.railPath ?? "");
  if (!railPath) return undefined;
  return { rungIndex, railPath, index };
}

function locationFromBranchElement(element: HTMLElement): InstructionLocation | undefined {
  const rungIndex = Number(element.dataset.rungIndex);
  const index = Number(element.dataset.branchIndex);
  if (!Number.isFinite(rungIndex) || !Number.isFinite(index)) return undefined;
  const railPath = parseRailPath(element.dataset.railPath ?? "");
  if (!railPath) return undefined;
  return { rungIndex, railPath, index };
}

function locationFromInstructionElement(element: HTMLElement): InstructionLocation | undefined {
  const rungIndex = Number(element.dataset.rungIndex);
  const index = Number(element.dataset.instructionIndex);
  if (!Number.isFinite(rungIndex) || !Number.isFinite(index)) return undefined;
  const railPath = parseRailPath(element.dataset.railPath ?? "");
  if (!railPath) return undefined;
  return { rungIndex, railPath, index };
}

function parseRailPath(raw: string): RailPath | undefined {
  const railPath = raw.split(".").filter(Boolean).map(Number);
  return railPath.some((part) => !Number.isFinite(part)) ? undefined : railPath;
}

function sameDeleteTarget(
  left: DeleteConfirmState,
  right: Omit<DeleteConfirmState, "expiresAt">,
): boolean {
  return (
    left.targetKind === right.targetKind &&
    left.laneIndex === right.laneIndex &&
    sameLocation(left, right)
  );
}

function distanceToBounds(
  point: PointerPoint,
  bounds: { bottom: number; left: number; right: number; top: number },
): number {
  const closestX = clamp(point.x, bounds.left, bounds.right);
  const closestY = clamp(point.y, bounds.top, bounds.bottom);
  return Math.hypot(point.x - closestX, point.y - closestY);
}

function domRectToBounds(rect: DOMRect): {
  bottom: number;
  left: number;
  right: number;
  top: number;
} {
  return { bottom: rect.bottom, left: rect.left, right: rect.right, top: rect.top };
}

function expandBounds(
  bounds: { bottom: number; left: number; right: number; top: number },
  amount: number,
): { bottom: number; left: number; right: number; top: number } {
  return {
    bottom: bounds.bottom + amount,
    left: bounds.left - amount,
    right: bounds.right + amount,
    top: bounds.top - amount,
  };
}

function hasInstructionDrag(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(INSTRUCTION_DRAG_MIME);
}

function createInstructionDragImage(
  segment: InstructionSegment,
  metrics: { width: number; height: number },
): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "ladder-drag-image";
  element.style.setProperty("--ladder-drag-image-width", `${metrics.width}px`);
  element.style.setProperty("--ladder-drag-image-height", `${Math.min(metrics.height, 84)}px`);

  const code = document.createElement("strong");
  code.textContent = segment.mnemonic;
  element.appendChild(code);

  const operands = segment.operands.filter(Boolean).join(" ");
  if (operands) {
    const copy = document.createElement("span");
    copy.textContent = operands;
    element.appendChild(copy);
  }

  return element;
}

function readInstructionDrag(dataTransfer: DataTransfer): InstructionDragPayload | undefined {
  const raw = dataTransfer.getData(INSTRUCTION_DRAG_MIME);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as InstructionDragPayload;
    if (parsed?.kind !== "instruction") return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

function clickedOperandIndex(target: EventTarget | null): number | undefined {
  if (!(target instanceof HTMLElement)) return undefined;
  const element = target.closest<HTMLElement>("[data-ladder-operand-index]");
  const index = Number(element?.dataset.ladderOperandIndex);
  return Number.isFinite(index) ? index : undefined;
}

function measureRail(
  segments: RailSegment[],
  sizing?: RailSizingContext,
  railPath: RailPath = [],
): { width: number; height: number } {
  if (segments.length === 0) {
    return {
      width: Math.max(160, INSERT_SLOT_WIDTH + measureInsertReservation(sizing, railPath, 0)),
      height: BRANCH_LANE_HEIGHT,
    };
  }

  let width = INSERT_SLOT_WIDTH + measureInsertReservation(sizing, railPath, 0);
  let height = BRANCH_LANE_HEIGHT;
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (!segment) continue;
    if (segment.kind === "branch") {
      const branch = measureBranch(segment, sizing, [...railPath, index]);
      width += branch.width;
      height = Math.max(height, branch.height);
    } else if (!isDraggingInstructionSource(sizing, railPath, index)) {
      width += measureInstruction(segment).width;
      height = Math.max(height, measureInstruction(segment).height);
    }
    width += INSERT_SLOT_WIDTH + measureInsertReservation(sizing, railPath, index + 1);
  }

  return { width, height };
}

function measureBranch(
  segment: BranchSegment,
  sizing?: RailSizingContext,
  branchPath: RailPath = [],
): { width: number; height: number } {
  const laneMetrics = segment.lanes.map((lane, laneIndex) =>
    measureRail(lane, sizing, [...branchPath, laneIndex]),
  );
  return {
    width: Math.max(...laneMetrics.map((metric) => metric.width), 180) + BRANCH_PADDING,
    height: laneMetrics.reduce(
      (sum, metric) => sum + Math.max(BRANCH_LANE_HEIGHT, metric.height),
      0,
    ),
  };
}

function isDraggingInstructionSource(
  sizing: RailSizingContext | undefined,
  railPath: RailPath,
  index: number,
): boolean {
  const source = sizing?.draggingInstruction?.source;
  return Boolean(
    source &&
    source.rungIndex === sizing?.rungIndex &&
    source.index === index &&
    sameRailPath(source.railPath, railPath),
  );
}

function measureInsertReservation(
  sizing: RailSizingContext | undefined,
  railPath: RailPath,
  index: number,
): number {
  if (!sizing) return 0;
  let reservedWidth = INSERT_SLOT_WIDTH;

  if (
    sizing.draggingInstruction &&
    sizing.activeDropTarget &&
    isInsertTarget(sizing.activeDropTarget, sizing.rungIndex, railPath, index)
  ) {
    reservedWidth = Math.max(
      reservedWidth,
      getInsertReservedWidth(sizing.draggingInstruction.width),
    );
  }

  if (
    sizing.keyboardInsertTarget &&
    isInsertTarget(sizing.keyboardInsertTarget, sizing.rungIndex, railPath, index)
  ) {
    reservedWidth = Math.max(reservedWidth, getInsertReservedWidth(KEYBOARD_INSERT_PREVIEW_WIDTH));
  }

  return Math.max(0, reservedWidth - INSERT_SLOT_WIDTH);
}

function getInsertReservedWidth(previewWidth: number): number {
  return Math.ceil(previewWidth + INSERT_SLOT_WIDTH + DROP_PREVIEW_GAP);
}

function isInsertTarget(
  target: InstructionLocation,
  rungIndex: number,
  railPath: RailPath,
  index: number,
): boolean {
  return (
    target.rungIndex === rungIndex &&
    target.index === index &&
    sameRailPath(target.railPath, railPath)
  );
}

function measureInstruction(
  segment: InstructionSegment,
  isEditing = false,
): { width: number; height: number } {
  const mnemonic = segment.mnemonic.toUpperCase();
  if (!hasInstructionIcon(mnemonic)) {
    return {
      width: measureBoxWidth(segment, isEditing),
      height: measureBoxHeight(segment),
    };
  }

  return { width: INLINE_INSTRUCTION_WIDTH, height: INLINE_INSTRUCTION_HEIGHT };
}

function measureBoxWidth(segment: InstructionSegment, isEditing = false): number {
  return measureBoxBodyWidth(segment, isEditing) + measureBoxOutputWidth(segment);
}

function measureBoxBodyWidth(segment: InstructionSegment, isEditing = false): number {
  const titleWidth = segment.mnemonic.length * 8 + 28;
  const rowWidths = segment.operands
    .map((operand, index) => {
      if (isOutputOperand(segment, index)) return 0;
      const labelWidth = getOperandLabel(segment.mnemonic, index).length * 7 + 18;
      const operandWidth = operand.length * 7 + 24;
      return labelWidth + operandWidth;
    })
    .filter((width) => width > 0);
  return clamp(
    Math.max(titleWidth, ...rowWidths, isEditing ? BOX_EDIT_MIN_WIDTH : BOX_MIN_WIDTH),
    BOX_MIN_WIDTH,
    BOX_MAX_WIDTH,
  );
}

function measureBoxHeight(segment: InstructionSegment): number {
  const rowCount = segment.operands.length;
  const outputCount = getOutputOperandMetadata(segment.mnemonic).length;
  const bodyHeight = BOX_TITLE_HEIGHT + Math.max(rowCount, 1) * BOX_ROW_HEIGHT + 8;
  const outputHeight =
    outputCount > 0 ? BOX_OUTPUT_TOP + outputCount * BOX_OUTPUT_ROW_HEIGHT + 8 : 0;
  return Math.max(bodyHeight, outputHeight);
}

function measureBoxLabelWidth(segment: InstructionSegment): number {
  const longest = Math.max(
    ...segment.operands.map((_, index) =>
      isOutputOperand(segment, index) ? 0 : getOperandLabel(segment.mnemonic, index).length,
    ),
    6,
  );
  return clamp(longest * 7 + 12, 44, 70);
}

function measureBoxOutputWidth(segment: InstructionSegment): number {
  const listWidth = measureBoxOutputListWidth(segment);
  return listWidth > 0 ? BOX_OUTPUT_GAP + listWidth : 0;
}

function measureBoxOutputListWidth(segment: InstructionSegment): number {
  const outputWidths = getOutputOperandMetadata(segment.mnemonic).map(
    (operand) => operand.label.length * 7 + 2,
  );
  if (outputWidths.length === 0) return 0;
  return clamp(Math.max(...outputWidths), BOX_OUTPUT_MIN_WIDTH, BOX_OUTPUT_MAX_WIDTH);
}

function isOutputOperand(segment: InstructionSegment, index: number): boolean {
  return getOperandMetadata(segment.mnemonic, index)?.usage === "output";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isOutputOnlyRail(segments: RailSegment[]): boolean {
  const instructions = segments.filter(
    (segment): segment is InstructionSegment => segment.kind === "instruction",
  );
  return (
    instructions.length > 0 &&
    instructions.length === segments.length &&
    instructions.every((instruction) => outputMnemonics.has(instruction.mnemonic.toUpperCase()))
  );
}

function parseRailSegments(
  text: string,
  path = "",
  routineId?: string,
  rungId?: string,
): RailSegment[] {
  const root = parseRailModelSegments(text);
  if (!routineId || !rungId) return root;
  return assignDebugFields(root, path, routineId, rungId);
}

function stableId(...parts: string[]): string {
  return parts
    .join(":")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function joinPath(parent: string, child: string): string {
  return parent ? `${parent}.${child}` : child;
}

function assignDebugFields(
  segments: RailSegment[],
  path: string,
  routineId: string,
  rungId: string,
): RailSegment[] {
  return segments.map((segment, index) => {
    if (segment.kind === "branch") {
      const branchPath = joinPath(path, `b${index}`);
      return {
        kind: "branch",
        lanes: segment.lanes.map((lane) => assignDebugFields(lane, branchPath, routineId, rungId)),
      };
    }

    const instructionPath = joinPath(path, `i${index}`);
    return {
      ...segment,
      debugId: stableId(
        "runtime-instruction",
        routineId,
        rungId,
        instructionPath,
        segment.mnemonic,
      ),
      debugPath: instructionPath,
    };
  });
}

function serializeSegments(segments: RailSegment[]): string {
  return segments
    .map((segment) =>
      segment.kind === "branch"
        ? `[${segment.lanes.map((lane) => serializeSegments(lane)).join(",")}]`
        : `${segment.mnemonic.toUpperCase()}(${segment.operands.join(",")})`,
    )
    .join("");
}

function stripTerminator(text: string): string {
  return text.trim().replace(/;$/, "");
}
