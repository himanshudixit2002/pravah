'use client';

import { INDIAN_STATE_CODES, OTHER_TERRITORY_CODE } from '@pravah/tax';
import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { LocateFixed } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { type Messages } from '@/i18n/messages';
import { roundCoordinate, type Coordinates } from '../lib/map';
import { type WizardBranch } from '../lib/view';
import { AddressStepSchema, type AddressStepOutput } from '../schemas';
import { MapPreview } from './map-preview';
import { OnboardingFormMessage } from './onboarding-form-message';
import { StepActions } from './step-actions';
import { useStepSubmit, type StepSave } from './use-step-form';

type StateKey = keyof Messages['onboarding']['address']['states'];

const FIELDS = [
  'line1',
  'line2',
  'city',
  'stateCode',
  'postalCode',
  'latitude',
  'longitude',
] as const;
const STATE_CODES = Object.keys(INDIAN_STATE_CODES).filter((code) => code !== OTHER_TERRITORY_CODE);

type LocateState = 'idle' | 'locating' | 'denied' | 'unavailable';

export interface AddressStepProps {
  readonly branch: WizardBranch | null;
  readonly onSave: StepSave<AddressStepOutput>;
  readonly onBack: () => void;
}

/** The default branch's address and map pin (required: it activates the business with the rest). */
export function AddressStep({ branch, onSave, onBack }: AddressStepProps) {
  const t = useTranslations('onboarding');
  const address = branch?.address;
  const form = useZodForm({
    schema: AddressStepSchema,
    defaultValues: {
      line1: address?.line1 ?? '',
      line2: address?.line2 ?? '',
      city: address?.city ?? '',
      stateCode: address?.stateCode ?? '',
      postalCode: address?.postalCode ?? '',
      latitude: branch?.latitude ?? null,
      longitude: branch?.longitude ?? null,
    },
  });
  const { pending, onSubmit } = useStepSubmit(form, FIELDS, onSave);
  const [locate, setLocate] = useState<LocateState>('idle');
  const latitude = form.watch('latitude');
  const longitude = form.watch('longitude');
  const pin: Coordinates | null =
    latitude !== null && longitude !== null ? { latitude, longitude } : null;
  const [anchor, setAnchor] = useState<Coordinates | null>(pin);

  const setPin = (next: Coordinates, recenter: boolean) => {
    form.setValue('latitude', next.latitude, { shouldDirty: true, shouldValidate: true });
    form.setValue('longitude', next.longitude, { shouldDirty: true, shouldValidate: true });
    if (recenter) setAnchor(next);
  };

  const locateMe = () => {
    if (!('geolocation' in navigator)) {
      setLocate('unavailable');
      return;
    }
    setLocate('locating');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocate('idle');
        setPin(
          {
            latitude: roundCoordinate(position.coords.latitude),
            longitude: roundCoordinate(position.coords.longitude),
          },
          true,
        );
      },
      (error) => setLocate(error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const stateOptions = STATE_CODES.map((code) => ({
    value: code,
    // reason: every GST state code except "other territory" has a label in the catalog.
    label: t(`address.states.${code as StateKey}`),
  }));

  return (
    <Form form={form} onSubmit={onSubmit} className="grid-cols-1 gap-6">
      <FormRootMessage />
      <FormField
        control={form.control}
        name="line1"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('address.line1')}</FormLabel>
            <FormControl>
              <Input autoComplete="address-line1" {...field} />
            </FormControl>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="line2"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('address.line2')}</FormLabel>
            <FormControl>
              <Input autoComplete="address-line2" {...field} />
            </FormControl>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      <div className="grid gap-5 @lg:grid-cols-2">
        <FormField
          control={form.control}
          name="city"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('address.city')}</FormLabel>
              <FormControl>
                <Input autoComplete="address-level2" {...field} />
              </FormControl>
              <OnboardingFormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="postalCode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('address.postalCode')}</FormLabel>
              <FormControl>
                <Input autoComplete="postal-code" inputMode="numeric" maxLength={6} {...field} />
              </FormControl>
              <OnboardingFormMessage />
            </FormItem>
          )}
        />
      </div>
      <FormField
        control={form.control}
        name="stateCode"
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel>{t('address.state')}</FormLabel>
            <FormControl>
              <SimpleSelect
                options={stateOptions}
                value={field.value}
                onValueChange={field.onChange}
                placeholder={t('address.statePlaceholder')}
                invalid={fieldState.invalid}
              />
            </FormControl>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />

      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">{t('address.pin')}</legend>
        <MapPreview
          value={pin}
          anchor={anchor}
          onChange={(next) => setPin(next, false)}
          label={t('address.mapLabel')}
          hint={t('address.mapHint')}
          emptyText={t('address.noPin')}
          describe={(coords) =>
            t('address.coordinates', { latitude: coords.latitude, longitude: coords.longitude })
          }
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={locateMe}
            loading={locate === 'locating'}
            leadingIcon={<LocateFixed />}
          >
            {locate === 'locating' ? t('address.locating') : t('address.useLocation')}
          </Button>
          {locate === 'denied' || locate === 'unavailable' ? (
            <p role="alert" className="text-sm text-destructive">
              {locate === 'denied' ? t('address.locationDenied') : t('address.locationUnavailable')}
            </p>
          ) : null}
        </div>
        <div className="grid gap-5 @lg:grid-cols-2">
          <FormField
            control={form.control}
            name="latitude"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('address.latitude')}</FormLabel>
                <FormControl>
                  <NumberInput
                    value={field.value}
                    onValueChange={(next) => {
                      field.onChange(next);
                      if (next !== null && longitude !== null)
                        setAnchor({ latitude: next, longitude });
                    }}
                    min={-90}
                    max={90}
                    precision={6}
                  />
                </FormControl>
                <OnboardingFormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="longitude"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('address.longitude')}</FormLabel>
                <FormControl>
                  <NumberInput
                    value={field.value}
                    onValueChange={(next) => {
                      field.onChange(next);
                      if (next !== null && latitude !== null)
                        setAnchor({ latitude, longitude: next });
                    }}
                    min={-180}
                    max={180}
                    precision={6}
                  />
                </FormControl>
                <OnboardingFormMessage />
              </FormItem>
            )}
          />
        </div>
      </fieldset>
      <StepActions onBack={onBack} pending={pending} submitLabel={t('nav.save')} />
    </Form>
  );
}
