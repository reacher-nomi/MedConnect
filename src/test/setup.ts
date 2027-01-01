// Adds matchers like toBeInTheDocument() and toBeDisabled() to expect().
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Unmount after every test so one test's DOM can't leak into the next.
afterEach(() => cleanup());
