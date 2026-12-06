// Provider registry. CALENDAR_PROVIDER=fake serves both providers from one in-memory fake (dev and tests).
import { FakeCalendarProvider } from './fake.js';
import { GoogleCalendarProvider } from './google.js';
import { MicrosoftCalendarProvider } from './microsoft.js';

export function createProviders({ mode, clock, fake }) {
  if (mode === 'fake') {
    const f = fake || new FakeCalendarProvider({ clock });
    return { fake: f, for: () => f };
  }
  const map = { google: new GoogleCalendarProvider(), microsoft: new MicrosoftCalendarProvider({ clock }) };
  return {
    fake: null,
    for(provider) {
      const p = map[provider];
      if (!p) throw new Error(`No calendar provider for ${provider}`);
      return p;
    },
  };
}
