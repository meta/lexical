/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/**
 * Shapes in .generated/api.json. Once a page is loaded, its Markdown fields
 * (`doc`, `summary` and `md`) hold HTML.
 */
export interface Tag {
  tag: string;
  md: string;
}
export interface Param {
  name: string;
  type: string;
  optional?: boolean;
  default?: string;
  doc?: string;
}
export interface Returns {
  type?: string;
  doc?: string;
}
export interface Signature {
  code: string;
  doc: string;
  params: Param[];
  returns?: Returns;
  tags: Tag[];
}
export interface Member {
  id: string;
  name: string;
  kind: 'accessor' | 'constructor' | 'method' | 'property';
  static: boolean;
  /** What is said about all of its overloads. */
  doc: string;
  /** One for each overload; only one for what is not a method. */
  signatures: Signature[];
  source: string;
}
export interface ApiEntry {
  url: string;
  module: string;
  name: string;
  kind: 'class' | 'enum' | 'function' | 'interface' | 'type' | 'variable';
  group: string;
  /** What is said about the whole; an overload can have its own. */
  doc: string;
  summary: string;
  tags: Tag[];
  source: string;
  code?: string;
  /** What is documented inside of its type. */
  fields?: Param[];
  /** The properties of its type, for the old site's anchors. */
  keys?: string[];
  returns?: Returns;
  signatures?: Signature[];
  members?: Member[];
}
export interface ApiItem {
  name: string;
  url: string;
  summary: string;
}
export interface ApiGroup {
  id: string;
  title: string;
  doc: string;
  items: ApiItem[];
}
export interface ApiModule {
  url: string;
  name: string;
  slug: string;
  package: string;
  doc: string;
  groups: ApiGroup[];
}
export interface ApiData {
  entries: ApiEntry[];
  modules: ApiModule[];
}
