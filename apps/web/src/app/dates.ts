const dayFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** Date courte d'une opération (AAAA-MM-JJ) : « 3 déc. ». */
export const dayText = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));
