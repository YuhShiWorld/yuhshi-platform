// Test stand-in for react-native-svg: renders the icon markup at the requested size and colour,
// as the real SvgXml does, so tests and the preview gallery can inspect it.
export function SvgXml({ xml, color, width, height }: { xml: string; color?: string; width?: number; height?: number }) {
  const sized = xml.replace('width="24" height="24"', `width="${width ?? 24}" height="${height ?? 24}"`);
  return (
    <span
      data-testid="svg"
      data-color={color}
      data-width={width}
      data-height={height}
      style={{ display: 'flex', color, width, height }}
      dangerouslySetInnerHTML={{ __html: sized }}
    />
  );
}

// The QR code draws squares with Svg and Rect: plain SVG elements in tests.
export default function Svg({ children, width, height, viewBox, ...rest }: { children?: React.ReactNode; width?: number; height?: number; viewBox?: string; [k: string]: unknown }) {
  return (
    <svg data-testid="svg" width={width} height={height} viewBox={viewBox} aria-label={rest.accessibilityLabel as string | undefined}>
      {children}
    </svg>
  );
}
export function Rect(props: { x?: number; y?: number; width?: number; height?: number; fill?: string }) {
  return <rect x={props.x} y={props.y} width={props.width} height={props.height} fill={props.fill} />;
}
// The camera's record ring.
export function Circle(props: { cx?: number; cy?: number; r?: number; stroke?: string; strokeWidth?: number; fill?: string }) {
  return <circle cx={props.cx} cy={props.cy} r={props.r} stroke={props.stroke} strokeWidth={props.strokeWidth} fill={props.fill} />;
}
// The orbit ring's gradient (the volume ring, the lock ring).
export function Defs({ children }: { children?: React.ReactNode }) {
  return <defs>{children}</defs>;
}
export function LinearGradient({ children, id }: { children?: React.ReactNode; id?: string }) {
  return <linearGradient id={id}>{children}</linearGradient>;
}
export function Stop(props: { offset?: string; stopColor?: string }) {
  return <stop offset={props.offset} stopColor={props.stopColor} />;
}
// The message signs and the spark.
export function Path(props: { d?: string; fill?: string; stroke?: string; strokeWidth?: number }) {
  return <path d={props.d} fill={props.fill} stroke={props.stroke} strokeWidth={props.strokeWidth} />;
}
