const LOGO_URL = 'https://raw.githubusercontent.com/taallabstudio/webpage/main/public/logo.png';

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <img
      src={LOGO_URL}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="shrink-0 object-contain"
      style={{ width: size, height: size }}
    />
  );
}

export function Logo({ name = 'TAAL LAB Mail' }: { name?: string }) {
  return (
    <div className="flex items-center gap-2">
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight text-fg">{name}</span>
    </div>
  );
}
