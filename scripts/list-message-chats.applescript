-- Read-only. macOS may ask permission to automate Messages on first use.
-- Output: chat ID <tab> name <tab> participant count, one chat per line.
on cleanText(value)
  set value to value as text
  set AppleScript's text item delimiters to {tab, return, linefeed}
  set parts to text items of value
  set AppleScript's text item delimiters to " "
  set value to parts as text
  set AppleScript's text item delimiters to ""
  return value
end cleanText

set resultLines to {}
tell application "Messages"
  repeat with currentChat in every chat
    set chatID to id of currentChat as text
    set memberCount to count of participants of currentChat
    if chatID contains ";+;" or memberCount > 1 then
      set chatName to ""
      try
        set chatName to name of currentChat as text
      end try
      if chatName is "missing value" or chatName is "" then set chatName to "Unnamed group chat"
      set end of resultLines to chatID & tab & my cleanText(chatName) & tab & memberCount
    end if
  end repeat
end tell
set AppleScript's text item delimiters to linefeed
return resultLines as text
