export function Timeline(): React.ReactElement {
  return (
    <section className="border-t border-border px-4 py-3">
      <div className="grid h-12 grid-cols-12 overflow-hidden rounded-md border border-border">
        {Array.from({ length: 12 }).map((_, index) => (
          <div key={index} className="border-r border-border bg-muted/30" style={{ opacity: 0.35 + index / 20 }} />
        ))}
      </div>
    </section>
  );
}
