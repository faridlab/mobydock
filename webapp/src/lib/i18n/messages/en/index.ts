// The English dictionary, one file per area of the interface. Its keys are the full set.
import { actions } from "./actions";
import { auth } from "./auth";
import { common } from "./common";
import { errors } from "./errors";
import { form } from "./form";
import { inputs } from "./inputs";
import { list } from "./list";
import { people } from "./people";
import { record } from "./record";
import { shared } from "./shared";
import { shell } from "./shell";
import { table } from "./table";
import { views } from "./views";

/** Every area on its own, so a test can check that no two areas define the same key. */
export const AREAS = {
  common,
  list,
  record,
  form,
  actions,
  shell,
  auth,
  table,
  inputs,
  errors,
  views,
  shared,
  people,
};

export const en = {
  ...common,
  ...list,
  ...record,
  ...form,
  ...actions,
  ...shell,
  ...auth,
  ...table,
  ...inputs,
  ...errors,
  ...views,
  ...shared,
  ...people,
};
