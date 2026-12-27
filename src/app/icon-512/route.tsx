import { ImageResponse } from "next/og";

export async function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0f766e",
          color: "#ffffff",
          fontSize: 210,
          fontWeight: 800,
          letterSpacing: -10,
        }}
      >
        OB
      </div>
    ),
    { width: 512, height: 512 },
  );
}
