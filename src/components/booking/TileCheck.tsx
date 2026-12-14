// TileCheck.tsx
// The tick in the corner of a selection tile. Colours follow the tile's aria-pressed (index.css).

const TileCheck = ({ selected }: { selected: boolean }) => (
  <span className="bk-tile-check" aria-hidden="true">
    <svg width="13" height="13" viewBox="0 0 11 11" fill="none" opacity={selected ? 1 : 0}>
      <path d="M1.5 5.5l2.75 2.75 4.75-4.75" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>
);

export default TileCheck;
