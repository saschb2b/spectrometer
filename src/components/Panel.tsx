import Box, { type BoxProps } from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";

interface PanelProps extends Omit<BoxProps, "title" | "sx"> {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  sx?: SxProps<Theme>;
  bodySx?: SxProps<Theme>;
}

function sxList(sx: SxProps<Theme> | undefined) {
  if (sx === undefined) return [];
  return Array.isArray(sx) ? (sx as readonly SxProps<Theme>[]) : [sx];
}

export function Panel({ title, actions, children, sx, bodySx, ...rest }: PanelProps) {
  return (
    <Box
      sx={
        [
          {
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
            minWidth: 0,
            bgcolor: tokens.surface,
            border: `1px solid ${tokens.border}`,
            borderRadius: 3,
            overflow: "hidden",
          },
          ...sxList(sx),
        ] as SxProps<Theme>
      }
      {...rest}
    >
      {(title ?? actions) ? (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            px: 1.75,
            minHeight: 44,
            flexWrap: "wrap",
            rowGap: 0.75,
            py: 0.5,
            borderBottom: `1px solid ${tokens.border}`,
            flexShrink: 0,
          }}
        >
          {typeof title === "string" ? (
            <Typography variant="subtitle2" sx={{ color: "text.primary", whiteSpace: "nowrap" }}>
              {title}
            </Typography>
          ) : (
            title
          )}
          <Box sx={{ flex: 1 }} />
          {actions}
        </Box>
      ) : null}
      <Box sx={[{ position: "relative", flex: 1, minHeight: 0 }, ...sxList(bodySx)] as SxProps<Theme>}>
        {children}
      </Box>
    </Box>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <Box
      component="kbd"
      sx={{
        fontFamily: tokens.mono,
        fontSize: 10.5,
        px: 0.6,
        py: 0.1,
        ml: 0.75,
        borderRadius: 1,
        border: `1px solid ${tokens.borderStrong}`,
        color: tokens.textDim,
        lineHeight: 1.5,
      }}
    >
      {children}
    </Box>
  );
}
