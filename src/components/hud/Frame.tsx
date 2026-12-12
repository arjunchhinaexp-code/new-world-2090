/** The instrument bezel: a crosshair bracket in each corner and ruled ticks along two edges. */
export function Frame() {
  const corner = 'absolute h-5 w-5 border-amber/80';
  return (
    <div className="pointer-events-none absolute inset-2 sm:inset-3" aria-hidden="true">
      <span className={`${corner} left-0 top-0 border-l border-t`} />
      <span className={`${corner} right-0 top-0 border-r border-t`} />
      <span className={`${corner} bottom-0 left-0 border-b border-l`} />
      <span className={`${corner} bottom-0 right-0 border-b border-r`} />
      {/* centre reticle */}
      <span className="absolute left-1/2 top-1/2 h-px w-3 -translate-x-1/2 bg-titanium/30" />
      <span className="absolute left-1/2 top-1/2 h-3 w-px -translate-y-1/2 bg-titanium/30" />
      {/* ruled edge */}
      <div className="absolute bottom-0 left-1/2 hidden h-2 w-[min(40vw,520px)] -translate-x-1/2 items-end justify-between lg:flex">
        {Array.from({ length: 41 }, (_, i) => (
          <span key={i} className={`w-px bg-titanium/25 ${i % 5 === 0 ? 'h-2' : 'h-1'}`} />
        ))}
      </div>
    </div>
  );
}
