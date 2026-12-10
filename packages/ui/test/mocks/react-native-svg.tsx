import type React from "react";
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

// Shapes for drawn parts (the Orbit save ring, the play pulse): plain SVG elements, so tests can read them.
type P = Record<string, unknown> & { children?: React.ReactNode; testID?: string };
const el = (tag: string) =>
  function Shape({ children, testID, pointerEvents: _p, style, ...rest }: P) {
    const attrs = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined).map(([k, v]) => [k === 'viewBox' ? k : k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), String(v)]));
    const Tag = tag as unknown as React.ElementType;
    return <Tag data-testid={testID} {...attrs} style={{ display: 'block', ...((style as object) ?? {}) }}>{children}</Tag>;
  };
export const Circle = el('circle');
export const Path = el('path');
export const G = el('g');
export const Defs = el('defs');
export const LinearGradient = el('linearGradient');
export const RadialGradient = el('radialGradient');
export const Stop = el('stop');
export const Rect = el('rect');
const Svg = el('svg');
export default Svg;
