import React from 'react';
import { useShareableFields } from '../../features/messaging/queries';
import { Skeleton } from '../ui/DataStates';

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

/**
 * Checkbox list of the details a patient can share with one researcher.
 * The list comes from the server (ContactRequest.SHAREABLE_FIELDS), so adding a
 * field there needs no frontend change. Nothing is ticked unless the patient
 * ticks it: sharing is opt-in.
 */
export function ShareDetailsPicker({ value, onChange, disabled }: Props) {
  const { data: fields, isPending, isError } = useShareableFields();

  if (isPending) {
    return (
      <div className="space-y-2" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-5 w-2/3" />
        ))}
      </div>
    );
  }
  if (isError || !fields) {
    return <p className="text-footnote text-danger-solid">Could not load the list. Try again.</p>;
  }

  const toggle = (key: string) =>
    onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);

  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-footnote font-medium text-fg-default">
        Choose what this researcher can see
      </legend>
      <ul className="space-y-2">
        {fields.map((f) => (
          <li key={f.key}>
            <label className="flex cursor-pointer items-start gap-3 rounded-control px-2 py-1.5 hover:bg-surface-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-accent-600"
                checked={value.includes(f.key)}
                onChange={() => toggle(f.key)}
              />
              <span className="text-body text-fg-default">{f.label}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-caption text-fg-subtle">
        Always visible: an age range, your gender and your condition. Your insurance, address,
        emergency contact and uploaded records are never shared. You can change this at any time in
        Messages.
      </p>
    </fieldset>
  );
}
