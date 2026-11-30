"use client";

import dynamic from "next/dynamic";
import Box from "@mui/material/Box";

// The dashboard depends on browser-only APIs (Web Audio, WebGL, localStorage): render it on the client.
const Dashboard = dynamic(() => import("@/components/Dashboard").then((m) => m.Dashboard), {
  ssr: false,
  loading: () => <Box sx={{ height: "100dvh", bgcolor: "background.default" }} />,
});

export default function Page() {
  return <Dashboard />;
}
