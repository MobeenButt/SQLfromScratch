import React from 'react';
import { render, screen } from '@testing-library/react';
import App from './App';

test('renders the query editor', () => {
  render(<App />);
  expect(screen.getByRole('textbox')).toBeTruthy();
});
