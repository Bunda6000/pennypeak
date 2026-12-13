import { configure } from '@testing-library/react';
import { beforeEach } from 'vitest';
import { setCurrency } from '../money';

// The CI machine runs the api and web tests side by side, so a screen can take longer than the
// library's 1 second to show what a test waits for. Give findBy and waitFor 5 seconds there.
configure({ asyncUtilTimeout: 5000 });

// Most fixtures are in denars; tests of other currencies set their own.
beforeEach(() => setCurrency('MKD'));

// Most screens are tested as someone who already uses the app: the get-started card is put away
// and the big green button goes straight to the camera. Their own tests remove these.
beforeEach(() => {
  localStorage.setItem('pennypeak.start', 'hidden');
  localStorage.setItem('pennypeak.addChosen', '1');
});
