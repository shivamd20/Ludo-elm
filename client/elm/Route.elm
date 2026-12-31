module Route exposing (Route(..), fromUrl, toString)

import Url exposing (Url)
import Url.Parser as Parser exposing ((</>), Parser)


type Route
    = Home
    | Match Int
    | Room String
    | History
    | Replay String


parser : Parser (Route -> a) a
parser =
    Parser.oneOf
        [ Parser.map Home Parser.top
        , Parser.map Match (Parser.s "match" </> Parser.int)
        , Parser.map (String.toUpper >> Room) (Parser.s "r" </> Parser.string)
        , Parser.map History (Parser.s "history")
        , Parser.map (String.toUpper >> Replay) (Parser.s "g" </> Parser.string)
        ]


fromUrl : Url -> Maybe Route
fromUrl =
    Parser.parse parser


toString : Route -> String
toString route =
    case route of
        Home ->
            "/"

        Match size ->
            "/match/" ++ String.fromInt size

        Room code ->
            "/r/" ++ code

        History ->
            "/history"

        Replay code ->
            "/g/" ++ code
