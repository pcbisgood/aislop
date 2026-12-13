export const metadata = {
  title: "Administration",
  robots: { index: false, follow: false },
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="wrap" style={{ paddingTop: 34, paddingBottom: 60, maxWidth: 1320 }}>
      {children}
    </div>
  );
}
