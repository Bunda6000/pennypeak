# ADR-056: Similar shop names and hints from the name in the bank import

Status: accepted

## Context

A shop appears on a statement under many spellings ("TINEKS MT PR.BR.", "TINEX MARKET 12", "MAKPETROL AD", "MAKPETROL"). Rules were matched on the exact key, so an answer the person had already given came back as a new question. Names also often say what the shop does ("BLOK KAFE", "RESTORAN …") and nothing used that on this page.

## Decision

For a group the person has not answered yet, the page fills in a category in this order, and says where it came from after the date:

1. A saved rule for the exact key ("Remembered from before").
2. An answer given a moment ago to a similar name on the same page ("Like a similar name you set"), so one answer fills the whole family of names.
3. A saved rule for a similar name (same note).
4. A word in the name that says what the shop does, using the same word lists as the bill scanner ("Suggested from “kafe”").

Similar means every word of the shorter key appears in the longer key, at least one of them is four letters or more, and a word may differ at its last letter or two when it is five letters or longer ("tinex" and "tineks"). Skip is never copied. The person can change any prefilled answer. Only keys with a saved or just-given answer are used, so a guess is never treated as something the person said.

## Consequences

- Fewer repeated questions; the number still open drops as soon as one family member is answered.
- A wrong guess shows its reason and costs one tap to change. Saving with "remember" stores the choice shown, as before.
- The matching is local, pure and tested in `similarMerchant.test.ts`.

## Colours

The category field of each bank line is coloured by who filled it: amber when nothing is chosen yet, blue when the app filled it in (a saved rule, a similar name, a word in the name, or money in as income), green when the person chose it. A small legend above the list names the three colours. The colours are drawn with the field's `data-tone` and have a rule for the glass look in `looks.css`.

## Built-in list of shops

`knownMerchants.ts` holds about 150 shop and service names of North Macedonia (and a few online ones) with the default category each belongs to: Tinex/Tineks, Vero, Ramstore, Stokomak, Makpetrol, Okta, Zegin, A1, EVN and so on. Names are compared in plain Latin letters, so "ТИНЕКС" and "Tineks" are the same, and a word may differ at its ending ("ramstor"/"ramstore"). The list is used inside `suggestCategory`, so the bill scanner gets it too, and it only fills in the blue suggestion: a category the person renamed or removed is skipped, and nothing is saved as a rule until they confirm. Generic words ("apteka", "restoran") stay in the keyword lists, so there is one place for each kind of hint. Next step, if the list is not enough: ask an AI model, only for the names still left, as a suggestion.

## Latin spelling of Macedonian words

Statements often write Macedonian in Latin letters ("RESTORAN", "KAFE", "APTEKA") while the keyword lists were Cyrillic or English, so "SKOPJE RESTORAN GET TREJD" got no suggestion. Keyword matching now turns both the lists and the text into plain Latin letters first (`matchForm`), so "ресторан" finds "restoran". The reason shown to the person still uses the original word from the list.
