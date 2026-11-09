import './globals.css';

export const metadata = {
  title: 'Automatic Watering System',
  description: 'Real-time soil moisture monitoring – Arduino Mega 2560',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
