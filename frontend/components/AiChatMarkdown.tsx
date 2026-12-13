"use client";

import { Fragment } from "react";
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  type MarkdownInlineToken,
} from "../lib/aiChatMarkdown";
import styles from "./AiChatMarkdown.module.css";

function renderInlineTokens(tokens: MarkdownInlineToken[]) {
  return tokens.map((token, index) => {
    if (token.type === "bold") {
      return (
        <strong key={index} className={styles.bold}>
          {token.value}
        </strong>
      );
    }
    if (token.type === "italic") {
      return <em key={index}>{token.value}</em>;
    }
    if (token.type === "code") {
      return (
        <code key={index} className={styles.code}>
          {token.value}
        </code>
      );
    }
    return <Fragment key={index}>{token.value}</Fragment>;
  });
}

export function AiChatMarkdown({
  text,
  inline = false,
  className,
}: {
  text: string;
  inline?: boolean;
  className?: string;
}) {
  if (!text) return null;

  if (inline) {
    return (
      <span className={className}>
        {renderInlineTokens(parseInlineMarkdown(text))}
      </span>
    );
  }

  const blocks = parseMarkdownBlocks(text);
  if (blocks.length === 0) {
    return <span className={className}>{text}</span>;
  }

  return (
    <div className={className ? `${styles.root} ${className}` : styles.root}>
      {blocks.map((block, blockIndex) => {
        if (block.type === "heading") {
          const levelClass =
            block.level === 1
              ? styles.h1
              : block.level === 2
                ? styles.h2
                : styles.h3;
          return (
            <p key={blockIndex} className={`${styles.heading} ${levelClass}`}>
              {renderInlineTokens(block.tokens)}
            </p>
          );
        }

        if (block.type === "ul") {
          return (
            <ul key={blockIndex} className={styles.list}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{renderInlineTokens(item)}</li>
              ))}
            </ul>
          );
        }

        if (block.type === "ol") {
          return (
            <ol key={blockIndex} start={block.start} className={styles.list}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{renderInlineTokens(item)}</li>
              ))}
            </ol>
          );
        }

        return (
          <p key={blockIndex} className={styles.paragraph}>
            {block.lines.map((lineTokens, lineIndex) => (
              <Fragment key={lineIndex}>
                {lineIndex > 0 ? <br /> : null}
                {renderInlineTokens(lineTokens)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
