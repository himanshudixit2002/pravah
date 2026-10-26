import { onlineManager } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { renderWithProviders } from '../test-utils/render';
import { OfflineBanner, OfflineBannerHost } from './OfflineBanner';

describe('OfflineBanner', () => {
  it('renders nothing while online', async () => {
    await renderWithProviders(<OfflineBanner online />);

    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });

  it('announces that saved data is shown while offline', async () => {
    await renderWithProviders(<OfflineBanner online={false} />);

    const banner = screen.getByRole('alert');
    expect(banner).toHaveTextContent(/You are offline/);
    expect(banner).toHaveTextContent(/Showing saved data/);
  });

  it('speaks Hindi when the app does', async () => {
    await renderWithProviders(<OfflineBanner online={false} />, 'hi-IN');

    expect(screen.getByRole('alert')).toHaveTextContent(/आप ऑफ़लाइन हैं/);
  });
});

describe('OfflineBannerHost', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('follows connectivity and keeps the screen below mounted', async () => {
    onlineManager.setOnline(true);
    await renderWithProviders(
      <OfflineBannerHost>
        <Text>Wallet</Text>
      </OfflineBannerHost>,
    );
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();

    await act(() => {
      onlineManager.setOnline(false);
    });
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(screen.getByText('Wallet')).toBeOnTheScreen();

    await act(() => {
      onlineManager.setOnline(true);
    });
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });
});
