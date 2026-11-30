import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { tokens } from "@/app/theme";

/** A titled block in the Lab workspace. Plain surface, one border — hierarchy comes from type. */
export function LabSection({
  title,
  hint,
  actions,
  children,
}: {
  title: string;
  hint?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Box
      component="section"
      sx={{ border: `1px solid ${tokens.border}`, borderRadius: 3, p: { xs: 1.5, md: 2 } }}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 2, mb: 1.5 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h3">{title}</Typography>
          {hint ? (
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.25 }}>
              {hint}
            </Typography>
          ) : null}
        </Box>
        {actions}
      </Box>
      {children}
    </Box>
  );
}
