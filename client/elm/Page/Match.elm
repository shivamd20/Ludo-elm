module Page.Match exposing (Model, Msg, init, socket, update, view)

import Browser.Navigation as Nav
import Html exposing (Html, text)
import Html.Attributes as A
import Json.Decode as D
import Json.Encode as E
import Route
import Session exposing (Session, SocketEvent(..))
import Ui


type alias Model =
    { size : Int
    , here : Int
    , connected : Bool
    }


type Msg
    = SocketEvent SocketEvent


type Incoming
    = Waiting Int
    | Matched String


init : Session -> Int -> ( Model, Cmd Msg )
init session size =
    ( { size = size, here = 0, connected = False }
    , Session.connect session "/api/match/ws" [ ( "t", E.string "queue" ), ( "size", E.int size ) ]
    )


socket : SocketEvent -> Msg
socket =
    SocketEvent


update : Nav.Key -> Msg -> Model -> ( Model, Cmd Msg )
update key (SocketEvent event) model =
    case event of
        Opened ->
            ( { model | connected = True }, Cmd.none )

        Lost ->
            ( { model | connected = False }, Cmd.none )

        Received value ->
            case D.decodeValue incoming value of
                Ok (Waiting count) ->
                    ( { model | here = count }, Cmd.none )

                Ok (Matched code) ->
                    ( model, Nav.replaceUrl key (Route.toString (Route.Room code)) )

                Err _ ->
                    ( model, Cmd.none )


incoming : D.Decoder Incoming
incoming =
    D.field "t" D.string
        |> D.andThen
            (\t ->
                case t of
                    "waiting" ->
                        D.map Waiting (D.field "count" D.int)

                    "matched" ->
                        D.map Matched (D.field "code" D.string)

                    _ ->
                        D.fail t
            )


view : Model -> Html Msg
view model =
    Html.main_ [ A.class "centre" ]
        [ Ui.notice
            (if model.connected then
                "Looking for players"

             else
                "Connecting…"
            )
            [ Html.div [ A.class "seats-found", A.attribute "aria-hidden" "true" ]
                (List.map
                    (\i ->
                        Html.span [ A.classList [ ( "found", i <= model.here ) ] ] [ Ui.pawn Nothing ]
                    )
                    (List.range 1 model.size)
                )
            , Html.p [ A.attribute "aria-live" "polite" ]
                [ text
                    (String.fromInt (max 1 model.here)
                        ++ " of "
                        ++ String.fromInt model.size
                        ++ " here. The game starts on its own as soon as everyone is found."
                    )
                ]
            , Html.p [ A.class "hint" ] [ text "Keep this page open. Sharing the site with a friend is the fastest way to fill a seat." ]
            , Ui.linkButton { label = "Cancel", class = "secondary", href = Route.toString Route.Home }
            ]
        ]
