/**
 * A tab of code. A plain tab passes `code`, which `CodeTabs` highlights on the server into a rich tab: `html` is the
 * highlighted markup and `content` the text the Copy button writes.
 *
 * @remarks
 * Both are strings because the tabs reach the browser as a JSON attribute, which a JSX or `unsafeHtml` value does not
 * survive.
 */
export type RadiantCodeTabItem =
	| {
			id: string;
			label: string;
			code: string;
			/** Pierre language of `code`. Inferred from the label and the source when omitted. */
			lang?: string;
	  }
	| {
			id: string;
			label: string;
			html: string;
			content: string;
	  };

export type RadiantCodeTabsProps = {
	name?: string;
	label?: string;
	tabs?: RadiantCodeTabItem[];
	copyLabel?: string;
	defaultSelectedKey?: string;
	selectedKey?: string;
};
