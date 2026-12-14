import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as appRoute from '@/core/platform/appRoute';
import { LandingPage } from './LandingPage';

describe('LandingPage', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('routes Start Host Stage to /host and Join via Phone QR to /join', async () => {
    const user = userEvent.setup();
    const navigateSpy = vi.spyOn(appRoute, 'navigateTo');

    render(<LandingPage />);

    expect(screen.getAllByAltText('EzOke').length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByRole('heading', {
        name: /your tv runs the videoke stage\. every phone is the songbook\./i,
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /start host stage/i }));
    expect(navigateSpy).toHaveBeenCalledWith('/host');

    await user.click(screen.getByRole('button', { name: /join via phone qr/i }));
    expect(navigateSpy).toHaveBeenCalledWith('/join');
  });

  it('opens RoleChoiceModal on Launch and handles Android install sheet', async () => {
    const user = userEvent.setup();
    render(<LandingPage />);

    await user.click(screen.getByRole('button', { name: /^launch$/i }));
    expect(screen.getByRole('dialog', { name: /choose how to start/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /choose how to start/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /install on android/i }));
    expect(screen.getByRole('dialog', { name: /install ezoke on android/i })).toBeInTheDocument();
  });

  it('updates interactive stage preview controls (play, next, sync, theme)', async () => {
    const user = userEvent.setup();
    render(<LandingPage />);

    const playBtn = screen.getByRole('button', { name: /^playing$/i });
    await user.click(playBtn);
    expect(screen.getByRole('button', { name: /^paused$/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^next$/i }));
    const stageDemo = document.getElementById('stage-demo');
    expect(stageDemo).not.toBeNull();
    expect(within(stageDemo!).getByText(/tadhana · up dharma down/i)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/score: 98/i);

    await user.click(screen.getByRole('button', { name: /^sync$/i }));
    expect(screen.getByText('Sync: +0.15s')).toBeInTheDocument();

    const neonBtn = screen.getByRole('button', { name: /^neon$/i });
    await user.click(neonBtn);
    expect(neonBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('plays selected track when clicking sample songbook code buttons and filters library features', async () => {
    const user = userEvent.setup();
    render(<LandingPage />);

    // Pause first to confirm selecting a songbook code resumes preview playback
    await user.click(screen.getByRole('button', { name: /^playing$/i }));
    expect(screen.getByRole('button', { name: /^paused$/i })).toBeInTheDocument();

    const carouselTrack = screen.getByTestId('landing-songbook-carousel-track');
    expect(carouselTrack).toHaveClass('kf-lp-carousel-track');

    const myWayBtn = screen.getByRole('button', { name: /10003\s+my way/i });
    await user.click(myWayBtn);

    expect(myWayBtn).toHaveAttribute('aria-pressed', 'true');
    const stageDemo = document.getElementById('stage-demo');
    expect(stageDemo).not.toBeNull();
    expect(within(stageDemo!).getByText('10003')).toBeInTheDocument();
    expect(within(stageDemo!).getByText(/my way · frank sinatra/i)).toBeInTheDocument();
    expect(within(stageDemo!).getAllByText(/and now, the end is near/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /^playing$/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /auto-add\s+completed songs saved/i }));
    const tablist = screen.getByRole('tablist', { name: /feature categories/i });
    expect(within(tablist).getByRole('tab', { name: /library & offline/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('filters feature cards by category and toggles mobile nav drawer', async () => {
    const user = userEvent.setup();
    render(<LandingPage />);

    const tablist = screen.getByRole('tablist', { name: /feature categories/i });
    const stageTab = within(tablist).getByRole('tab', { name: /stage & lyrics/i });
    await user.click(stageTab);

    expect(stageTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: /better lyrics \+ line fallback/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /host tv \+ phone songbook/i }),
    ).not.toBeInTheDocument();

    const menuToggle = screen.getByRole('button', { name: /toggle navigation menu/i });
    await user.click(menuToggle);
    expect(menuToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('navigation', { name: /mobile navigation/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(menuToggle).toHaveAttribute('aria-expanded', 'false');
  });
});
