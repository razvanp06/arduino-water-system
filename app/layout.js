import './globals.css';

export const metadata = {
  title: 'Sistem automat de udare',
  description: 'Monitorizare în timp real a umidității solului – Arduino Mega 2560',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ro">
      <body>{children}</body>
    </html>
  );
}
