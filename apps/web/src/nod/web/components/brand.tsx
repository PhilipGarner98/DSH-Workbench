export function SteveAvatar({
  size,
  mode = 'still',
}: {
  size?: number;
  mode?: 'thinking' | 'bounce' | 'still';
}) {
  return (
    <img
      src="/steve-avatar.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      width={size}
      height={size}
      className="steve-avatar"
      data-mode={mode}
    />
  );
}

export function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <span className={`brand-glyph ${small ? 'brand-glyph-small' : ''}`} aria-hidden="true">
      <SteveAvatar />
    </span>
  );
}
