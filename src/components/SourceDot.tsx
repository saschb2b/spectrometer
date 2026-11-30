import Box from "@mui/material/Box";

/** A source's colour as a legend key — only next to visualisations that encode sources by colour alone. */
export function SourceDot({
  color,
  size = 8,
  live = false,
}: {
  color: string;
  size?: number;
  live?: boolean;
}) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-block",
        width: size,
        height: size,
        borderRadius: "50%",
        bgcolor: color,
        flexShrink: 0,
        ...(live
          ? {
              animation: "sourcePulse 1.8s ease-out infinite",
              "@keyframes sourcePulse": {
                "0%": { boxShadow: `0 0 0 0 ${color}66` },
                "70%": { boxShadow: `0 0 0 6px ${color}00` },
                "100%": { boxShadow: `0 0 0 0 ${color}00` },
              },
            }
          : {}),
      }}
    />
  );
}
