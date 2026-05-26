import { Pause, RotateCcw, StepForward } from "lucide-react";
import { Button } from "./ui/button";

export function RuntimePanel(): React.ReactElement {
  return (
    <section className="flex items-center gap-2 border-t border-border px-4 py-2">
      <Button variant="outline" title="Pause runtime">
        <Pause size={15} /> Pause
      </Button>
      <Button variant="outline" title="Step one scan">
        <StepForward size={15} /> Step Scan
      </Button>
      <Button variant="outline" title="Create runtime snapshot">
        <RotateCcw size={15} /> Snapshot
      </Button>
      <span className="ml-auto text-muted-foreground">Embedded worker runtime is the default execution target.</span>
    </section>
  );
}
