import { fireEvent, render, screen } from '@testing-library/react';
import { errorApiRef } from '@backstage/core-plugin-api';
import { TestApiProvider } from '@backstage/test-utils';
import { CopyableErrorAlert } from './CopyableErrorAlert';

const errorApi = { post: jest.fn(), error$: jest.fn() };

describe('CopyableErrorAlert', () => {
  it('says what could not be read and why, and copies the reason', () => {
    // react-use's useCopyToClipboard copies via document.execCommand; stub
    // it so jsdom does not fall back to window.prompt().
    document.execCommand = jest.fn(() => true);
    render(
      <TestApiProvider apis={[[errorApiRef, errorApi]]}>
        <CopyableErrorAlert
          title="Could not read OCIRepository cert-manager in meadow"
          message="ocirepositories cert-manager not found"
        />
      </TestApiProvider>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'Could not read OCIRepository cert-manager in meadow',
    );
    expect(alert).toHaveTextContent('ocirepositories cert-manager not found');
    fireEvent.click(screen.getByRole('button', { name: 'Copy error' }));
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(document.execCommand).toHaveBeenCalledWith('copy');
  });
});
