import { useEffect, useRef } from 'react';
import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView,
  lineNumbers,
  drawSelection,
  keymap,
  highlightActiveLineGutter,
  gutter,
} from '@codemirror/view';
import { lintKeymap, lintGutter } from '@codemirror/lint';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import {
  indentOnInput,
  bracketMatching,
  foldGutter,
  foldKeymap,
  forceParsing,
} from '@codemirror/language';
import {
  autocompletion,
  completionKeymap,
  closeBrackets,
  closeBracketsKeymap,
} from '@codemirror/autocomplete';
import { vsCodeLight } from '@fsegurai/codemirror-theme-vscode-light';
import { vsCodeDark } from '@fsegurai/codemirror-theme-vscode-dark';
import { yaml, yamlLanguage } from '@codemirror/lang-yaml';
import { yamlCompletion, yamlSchema } from 'codemirror-json-schema/yaml';
import {
  jsonSchema,
  stateExtensions,
  updateSchema,
} from 'codemirror-json-schema';
import { makeStyles } from '@material-ui/core';
import classNames from 'classnames';

const vsCodeLightBackgroundColor = '#ffffff';
const vsCodeDarkBackgroundColor = '#1e1e1e';

const useStyles = makeStyles(theme => ({
  editorWrapper: {
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: theme.shape.borderRadius,
    backgroundColor:
      theme.palette.type === 'light'
        ? vsCodeLightBackgroundColor
        : vsCodeDarkBackgroundColor,
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
    height: '100%',
    minHeight: '144px',
  },
  editorWrapperError: {
    borderColor: theme.palette.error.main,
  },
}));

// CodeMirror parses lazily up to the viewport, so the outer levels of a long
// document get no fold markers until the rest is parsed.
const parseFully = (view: EditorView) =>
  forceParsing(view, view.state.doc.length, 100);

/** The schema's completions alone, without its linter and its hover. */
const yamlSchemaCompletion = (schema: any) => [
  yaml(),
  yamlLanguage.data.of({ autocomplete: yamlCompletion() }),
  stateExtensions(schema),
];

type YamlEditorProps = {
  initialValue?: string;
  schema?: any;
  /**
   * What the schema of a YAML document does; fixed at mount. `validate`, the
   * default, completes keys and marks values that do not match, reading the
   * document as YAML 1.2. `complete` only completes: for a caller that checks
   * the document by other rules, such as Helm's YAML 1.1.
   */
  schemaMode?: 'validate' | 'complete';
  onChange?: (value: string) => void;
  height?: string;
  maxHeight?: string;
  theme?: 'light' | 'dark';
  error?: boolean;
  readOnly?: boolean;
  /** Syntax of the document; fixed at mount. */
  language?: 'yaml' | 'json';
  /** Accessible name of the editable content; fixed at mount. */
  ariaLabel?: string;
  /** The id of a text about the content, such as its error. */
  describedBy?: string;
};

/** What screen readers say with the editable content; follows the prop. */
const description = new Compartment();

const describedByAttribute = (id: string | undefined) =>
  id ? EditorView.contentAttributes.of({ 'aria-describedby': id }) : [];

export const YamlEditor = ({
  initialValue = '',
  schema = null,
  schemaMode = 'validate',
  onChange = () => {},
  height,
  maxHeight = 'auto',
  theme = 'light',
  error = false,
  readOnly = false,
  language = 'yaml',
  ariaLabel,
  describedBy,
}: YamlEditorProps) => {
  const classes = useStyles();
  const editorRef = useRef(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);

  // Keep onChange ref up to date
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!editorRef.current) return;

    const commonExtensions = [
      gutter({ class: 'CodeMirror-lint-markers' }),
      // The cursor rests on the first character, so a read-only view would
      // open with a bracket highlighted.
      readOnly ? [] : bracketMatching(),
      highlightActiveLineGutter(),
      closeBrackets(),
      history(),
      autocompletion(),
      lineNumbers(),
      lintGutter(),
      indentOnInput(),
      drawSelection(),
      foldGutter(),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...completionKeymap,
        ...lintKeymap,
        indentWithTab,
      ]),
      ariaLabel
        ? EditorView.contentAttributes.of({ 'aria-label': ariaLabel })
        : [],
      description.of(describedByAttribute(describedBy)),
      EditorState.readOnly.of(readOnly),
      EditorState.tabSize.of(2),
      EditorView.lineWrapping,
      EditorView.updateListener.of(update => {
        if (update.docChanged && onChangeRef.current && !readOnly) {
          onChangeRef.current(update.state.doc.toString());
        }
      }),
    ];

    const yamlExtensions =
      schemaMode === 'complete' ? yamlSchemaCompletion : yamlSchema;

    // Create editor state with JSON schema support for the chosen syntax
    const state = EditorState.create({
      doc: initialValue,
      extensions: [
        commonExtensions,
        language === 'json'
          ? jsonSchema(schema ?? {})
          : yamlExtensions(schema ?? {}),
        theme === 'light' ? vsCodeLight : vsCodeDark,
      ],
    });

    // Create editor view
    const view = new EditorView({
      state,
      parent: editorRef.current,
    });

    viewRef.current = view;
    if (readOnly) parseFully(view);

    // Cleanup on unmount
    // eslint-disable-next-line consistent-return
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run once on mount

  // Update document when initialValue changes after mount
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    const currentDoc = view.state.doc.toString();
    if (initialValue !== currentDoc) {
      view.dispatch({
        changes: {
          from: 0,
          to: currentDoc.length,
          insert: initialValue,
        },
      });
      if (readOnly) parseFully(view);
    }
  }, [initialValue, readOnly]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: description.reconfigure(describedByAttribute(describedBy)),
    });
  }, [describedBy]);

  // Update schema when it changes
  useEffect(() => {
    if (viewRef.current && schema) {
      updateSchema(viewRef.current, schema);
    }
  }, [schema]);

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className={classNames(
        classes.editorWrapper,
        error && classes.editorWrapperError,
      )}
      style={height ? { minHeight: height } : undefined}
      onClick={() => viewRef.current?.focus()}
    >
      <div ref={editorRef} style={{ maxHeight, overflow: 'auto' }} />
    </div>
  );
};
