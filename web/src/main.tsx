import '@mantine/core/styles.css';
import '@fontsource/rubik/hebrew-400.css';
import '@fontsource/rubik/hebrew-500.css';
import '@fontsource/rubik/hebrew-600.css';
import '@fontsource/rubik/hebrew-700.css';
import '@fontsource/rubik/hebrew-800.css';
import '@fontsource/rubik/latin-400.css';
import '@fontsource/rubik/latin-500.css';
import '@fontsource/rubik/latin-600.css';
import '@fontsource/rubik/latin-700.css';
import '@fontsource/rubik/latin-800.css';
import './theme/global.css';
import { DirectionProvider, MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { invariant } from '@shift-grid/rules';
import { App } from './App.tsx';
import { DIRECTION, LOCALE } from './i18n/index.ts';
import { cssVariablesResolver } from './theme/css-variables.ts';
import { mantineTheme } from './theme/mantine-theme.ts';
import { startAppUpdates } from './sw-update.ts';

// Lang/dir set at runtime from the locale (default he → rtl).
document.documentElement.lang = LOCALE;
document.documentElement.dir = DIRECTION;

startAppUpdates();

const queryClient = new QueryClient();

const root = document.getElementById('root');
invariant(root, 'index.html must contain #root');

createRoot(root).render(
  <StrictMode>
    <DirectionProvider initialDirection={DIRECTION}>
      <MantineProvider
        theme={mantineTheme}
        cssVariablesResolver={cssVariablesResolver}
        defaultColorScheme="auto"
      >
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MantineProvider>
    </DirectionProvider>
  </StrictMode>,
);
