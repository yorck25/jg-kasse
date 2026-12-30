import "./globals.css";
export const metadata = { title: "JG Kasse", icons: { icon: "/kasse.svg" } };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
