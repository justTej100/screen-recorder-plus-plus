// Small helpers for working with the page.

// Finds one element, for example find('#stop').
export function find(selector) {
  return document.querySelector(selector);
}

// Creates an element with an optional class and text.
export function createElement(tag, className = '', text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}
