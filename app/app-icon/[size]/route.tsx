import { ImageResponse } from "next/og";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const { size } = await params;
  if (size !== "192" && size !== "512")
    return new Response(null, { status: 404 });
  const n = Number(size);
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: n,
        height: n,
        background: "#5145bc",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {[0, 1].map((i) => (
        <div
          key={i}
          style={{
            height: n * 0.55,
            width: n * 0.112,
            margin: n * 0.057,
            borderRadius: n * 0.04,
            background: "#ffffff",
            transform: "skewX(-20deg)",
          }}
        />
      ))}
    </div>,
    { width: n, height: n },
  );
}
