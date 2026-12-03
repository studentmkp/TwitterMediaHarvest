# Media Harvest

A browser extension that downloads the images and videos in posts on X (Twitter) and Threads.

## Language

### Platforms and posts

**Platform**:
The site a piece of media comes from: either X or Threads.
_Avoid_: Site, source, service

**Post**:
A single post on any Platform.
_Avoid_: Status, thread, entry

**Tweet**:
A Post on X. Used only for X; a Post on Threads is a Threads post, never a Tweet.
_Avoid_: Using "tweet" for a Threads post

**Post ID**:
The identifier of a Post on its Platform: the numeric tweet id on X, the shortcode (such as `C8abcXYZ`) on Threads.
_Avoid_: Code, slug

**Author**:
The account that published a Post, known by its username (screen name on X) and its numeric user id.
_Avoid_: User, poster, owner

### Media

**Media**:
One image or video in a Post. A carousel holds several Media.
_Avoid_: Attachment, asset

**Media File**:
The file downloaded for one Media, at the highest quality the Post offers.
_Avoid_: Download, asset
