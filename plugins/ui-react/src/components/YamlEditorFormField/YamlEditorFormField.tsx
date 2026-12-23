import { memo } from 'react';
import {
  Box,
  FormControl,
  FormLabel,
  Tooltip,
  useTheme,
} from '@material-ui/core';
import InfoOutlinedIcon from '@material-ui/icons/InfoOutlined';
import { JSONSchema7 } from 'json-schema';
import { YamlEditor } from '../YamlEditor';

type YamlEditorFormFieldProps = {
  id?: string;
  label?: string;
  helperText?: string;
  required?: boolean;
  disabled?: boolean;
  error?: boolean;
  value: string;
  onChange?: (value: string) => void;
  height?: number;
  /** Pixels, or any CSS length such as `calc(100vh - 200px)`. */
  maxHeight?: number | string;
  schema?: JSONSchema7;
  /** `complete` for a schema that completes keys and marks nothing. */
  schemaMode?: 'validate' | 'complete';
  readOnly?: boolean;
  language?: 'yaml' | 'json';
  /** The id of a text about the value, such as its error. */
  describedBy?: string;
};

export const YamlEditorFormField = memo(
  ({
    label,
    required,
    disabled,
    error,
    helperText,
    value,
    onChange,
    height,
    maxHeight,
    schema,
    schemaMode,
    readOnly,
    language,
    describedBy,
  }: YamlEditorFormFieldProps) => {
    const theme = useTheme();
    return (
      <FormControl
        fullWidth
        required={required}
        disabled={disabled}
        error={error}
      >
        {label && (
          <FormLabel>
            <Box display="flex" alignItems="center" style={{ gap: 4 }}>
              {label}
              {helperText && (
                <Tooltip title={helperText} arrow>
                  <InfoOutlinedIcon fontSize="inherit" />
                </Tooltip>
              )}
            </Box>
          </FormLabel>
        )}

        <Box mt={1}>
          <YamlEditor
            initialValue={value}
            schema={schema}
            schemaMode={schemaMode}
            onChange={onChange}
            height={height !== undefined ? `${height}px` : undefined}
            maxHeight={
              typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight
            }
            theme={theme.palette.type}
            error={error}
            readOnly={readOnly}
            language={language}
            ariaLabel={label}
            describedBy={describedBy}
          />
        </Box>
      </FormControl>
    );
  },
);
