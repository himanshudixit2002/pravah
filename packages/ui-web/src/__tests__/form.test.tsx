import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CommonErrors } from '@pravah/kernel';
import { Button } from '../components/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
  applyDomainError,
  useZodForm,
} from '../components/form';
import { Input } from '../components/input';
import { renderWithProviders, screen, waitFor } from './test-utils';

const schema = z.object({
  name: z.string().min(2, 'NAME_TOO_SHORT'),
  email: z.string().email('EMAIL_INVALID'),
});

const translations: Record<string, string> = {
  NAME_TOO_SHORT: 'Name needs at least 2 characters',
  EMAIL_INVALID: 'Enter a valid email',
  CONFLICT: 'Someone changed this record',
};

function Demo({
  onSubmit,
  fail,
}: {
  onSubmit: (values: z.output<typeof schema>) => void;
  fail?: boolean;
}) {
  const form = useZodForm({ schema, defaultValues: { name: '', email: '' } });
  const t = (code: string) => translations[code];
  return (
    <Form
      form={form}
      onSubmit={(values) => {
        if (fail) {
          applyDomainError(form, CommonErrors.Conflict(), t);
          return;
        }
        onSubmit(values);
      }}
    >
      <FormField
        control={form.control}
        name="name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Name</FormLabel>
            <FormControl>
              <Input {...field} />
            </FormControl>
            <FormMessage t={t} />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="email"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Email</FormLabel>
            <FormControl>
              <Input {...field} />
            </FormControl>
            <FormMessage t={t} />
          </FormItem>
        )}
      />
      <FormRootMessage />
      <Button type="submit">Submit</Button>
    </Form>
  );
}

describe('Form', () => {
  it('shows translated validation messages and wires aria attributes', async () => {
    const onSubmit = vi.fn();
    const { user } = renderWithProviders(<Demo onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Name needs at least 2 characters')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email')).toBeInTheDocument();
    const name = screen.getByLabelText('Name');
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name.getAttribute('aria-describedby')).toContain('form-item-message');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits valid values', async () => {
    const onSubmit = vi.fn();
    const { user } = renderWithProviders(<Demo onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText('Name'), 'Priya');
    await user.type(screen.getByLabelText('Email'), 'priya@example.com');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ name: 'Priya', email: 'priya@example.com' }),
    );
  });

  it('maps a DomainError to the root message through t', async () => {
    const { user } = renderWithProviders(<Demo onSubmit={vi.fn()} fail />);
    await user.type(screen.getByLabelText('Name'), 'Priya');
    await user.type(screen.getByLabelText('Email'), 'priya@example.com');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Someone changed this record')).toBeInTheDocument();
  });
});
