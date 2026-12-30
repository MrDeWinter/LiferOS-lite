import React from 'react';
import {
  CodeBlock,
  CodeBlockBody,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFilename,
  CodeBlockFiles,
  CodeBlockHeader,
  CodeBlockItem,
  type BundledLanguage
} from '../../kibo-ui/code-block';

interface CodeBlockEmbedProps {
  code: string;
  language: BundledLanguage;
  filename: string;
}

export const CodeBlockEmbed: React.FC<CodeBlockEmbedProps> = ({ code, language, filename }) => {
  const data = [{ language, filename, code }];

  return (
    <div style={{ margin: '0.75rem 0' }}>
      <CodeBlock data={data} defaultValue={language}>
        <CodeBlockHeader>
          <CodeBlockFiles>
            {(item) => (
              <CodeBlockFilename key={item.language} value={item.language}>
                {item.filename}
              </CodeBlockFilename>
            )}
          </CodeBlockFiles>
          <CodeBlockCopyButton />
        </CodeBlockHeader>
        <CodeBlockBody>
          {(item) => (
            <CodeBlockItem key={item.language} value={item.language}>
              <CodeBlockContent language={item.language as BundledLanguage}>{item.code}</CodeBlockContent>
            </CodeBlockItem>
          )}
        </CodeBlockBody>
      </CodeBlock>
    </div>
  );
};
