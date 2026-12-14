// A live row shows the ID on its button and names the button with the full
// reading. Check both so a value elsewhere in the table cannot match the ID.
export function readingButton(scope, id) {
  return scope.getByRole("cell").getByRole("button", { name: id })
    .and(scope.getByText(id, { exact: true }))
}
