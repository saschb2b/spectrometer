import Box from "@mui/material/Box";
import { BAND_CENTERS, BAND_COUNT } from "@/dsp/bands";

/** Compact fingerprint: the source's excess over baseline per 1/12-octave band (20 Hz – 20 kHz). */
export function SignatureBars({
  signature,
  color = "rgba(203,213,225,0.6)",
  height = 28,
}: {
  signature: number[];
  color?: string;
  height?: number;
}) {
  const first = BAND_CENTERS.findIndex((f) => f >= 20);
  const last = BAND_CENTERS.findIndex((f) => f > 20000);
  const end = last < 0 ? BAND_COUNT : last;
  const values = signature.slice(first, end);
  const max = Math.max(12, ...values);
  const n = values.length;
  return (
    <Box
      component="svg"
      viewBox={`0 0 ${n} ${height}`}
      preserveAspectRatio="none"
      sx={{ width: "100%", height, display: "block" }}
    >
      <rect x={0} y={height - 1} width={n} height={1} fill="rgba(148,163,184,0.18)" />
      {values.map((v, i) =>
        v > 0 ? (
          <rect
            key={i}
            x={i + 0.1}
            width={0.8}
            y={height - (v / max) * height}
            height={(v / max) * height}
            fill={color}
            opacity={0.4 + 0.6 * (v / max)}
          />
        ) : null,
      )}
    </Box>
  );
}
